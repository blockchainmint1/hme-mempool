// The public REST API of a UTXO chain: /<chain>/api/* and /<chain>/api/v1/*.
//
// Most routes forward to the chain's own backend (mempool API + address
// indexer). A few are computed here because the backend, running in
// bitcoind-only mode, does not implement them or assumes Bitcoin's
// parameters: hashrate history, block times, pool share, and on some chains
// the retarget estimate and recommended fees. The registry (lib/chains.ts)
// decides which, so TXC and ISK share every line of this file.

import { boundedText } from "@/lib/api/body";
import { CORS_HEADERS, errorResponse, jsonResponse } from "@/lib/api/cors";
import { lastGood, rememberGood, staleResponse } from "@/lib/api/stale-cache";
import type { UtxoChainMeta } from "@/lib/chains";
import {
  backendUrl,
  fetchBlockPage,
  fetchBlocksAt,
  fetchTipHeight,
  getJson,
  indexerUrl,
  mapWithConcurrency,
  proxy,
  proxyPost,
} from "./backend.server";
import {
  difficultyFromChunks,
  hashrateFromBlocks,
  sampleHeights,
  seriesFromChunks,
  type BlockHeaderLite,
  type Window,
} from "./hashrate";
import { decodeOpReturn } from "./omni";
import { fetchPoolNetworkStats } from "./pool.server";
import { POOL_WINDOWS, WINDOW_SECONDS, tallyPools, type PoolWindow } from "./pools";
import { getPrice } from "./price.server";
import { sendTelegramNotice } from "./notify.server";

const HEX64 = /^[0-9a-fA-F]{64}$/;
const ADDRESS = /^[A-Za-z0-9]{14,120}$/;
const HEIGHT = /^\d{1,9}$/;
/** Anything forwarded to the backend must look like a plain API path. */
const SAFE_PATH = /^(?:\/[A-Za-z0-9_.-]+)+$/;
const SAFE_QUERY = /^[A-Za-z0-9_=&.,-]{0,200}$/;
/** A raw transaction is at most 100 kvB, i.e. 800 kB of hex with witness data. */
const MAX_BROADCAST_BYTES = 1_000_000;

function json(body: unknown, cacheSeconds: number): Response {
  return jsonResponse(body, {
    headers: { "Cache-Control": `public, max-age=${cacheSeconds}, s-maxage=${cacheSeconds}` },
  });
}

function jsonText(payload: string, cacheSeconds: number): Response {
  return new Response(payload, {
    status: 200,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": `public, max-age=${cacheSeconds}, s-maxage=${cacheSeconds}`,
      ...CORS_HEADERS,
    },
  });
}

function clampInt(raw: string | null, fallback: number, min: number, max: number): number {
  const n = Number(raw ?? fallback);
  return Math.max(min, Math.min(max, Number.isFinite(n) ? Math.floor(n) : fallback));
}

// ---------- computed: hashrate ----------

const HASHRATE_WINDOWS: Window[] = ["1d", "1w", "1m", "3m", "1y"];

async function hashrate(chain: UtxoChainMeta, url: URL): Promise<Response> {
  const window = (url.searchParams.get("window") ?? "1w") as Window;
  if (!HASHRATE_WINDOWS.includes(window)) {
    return errorResponse(`invalid window — use one of ${HASHRATE_WINDOWS.join(", ")}`, 400);
  }
  const cacheKey = `${chain.id}:hashrate:${window}`;
  const stale = () => {
    const entry = lastGood(cacheKey, 60 * 60_000);
    return entry ? staleResponse(entry) : null;
  };

  // Best effort and in parallel: the pool never delays or fails the response.
  const poolPromise = fetchPoolNetworkStats(chain);

  let tip: number;
  try {
    tip = await fetchTipHeight(chain);
  } catch (e) {
    console.error(`[${chain.id}] tip lookup failed`, e);
    return stale() ?? errorResponse("Upstream unavailable", 502);
  }

  const heights = sampleHeights(tip, window, chain.blockTimeSec);
  const chunks = await mapWithConcurrency(heights, 8, (h) => fetchBlocksAt(chain, h));
  const populated = chunks.filter((c) => c.length > 0);
  if (populated.length === 0) {
    return stale() ?? errorResponse("no block data returned from backend", 502);
  }

  // Chain-derived "now": median of the three most recent chunk estimates.
  // Chunks are not contiguous, so their blocks cannot be pooled (the gaps
  // would inflate the time span); a median across them removes the
  // luck-driven outliers that make one 15-block chunk swing 2-3x.
  const byHeight = [...populated].sort(
    (a, b) => Math.max(...b.map((x) => x.height)) - Math.max(...a.map((x) => x.height)),
  );
  const recent = byHeight
    .slice(0, 3)
    .map(hashrateFromBlocks)
    .filter((h) => h > 0)
    .sort((a, b) => a - b);
  const computedHashrate = recent.length
    ? recent.length % 2
      ? recent[recent.length >> 1]
      : (recent[recent.length / 2 - 1] + recent[recent.length / 2]) / 2
    : 0;
  const computedDifficulty = byHeight[0]?.[0]?.difficulty ?? 0;

  const pool = await poolPromise;
  const payload = JSON.stringify({
    window,
    tipHeight: tip,
    computedAt: Math.floor(Date.now() / 1000),
    currentHashrate: pool?.networkHashrate ?? computedHashrate,
    currentDifficulty: pool?.difficulty || computedDifficulty,
    /** Where `currentHashrate` came from. */
    source: pool ? "pool" : "chain",
    /** Chain-derived estimate, always present for comparison. */
    computedHashrate,
    poolWorkers: pool?.poolWorkers ?? null,
    blocks24h: pool?.blocks24h ?? null,
    blockReward: pool?.reward ?? null,
    hashrates: seriesFromChunks(populated),
    difficulty: difficultyFromChunks(populated),
    formula: "hashrate = difficulty * 2^32 / avg_block_time_sec",
    sampleSizePerPoint: 15,
  });
  rememberGood(cacheKey, payload);
  // The 1d window churns; a year is basically static.
  return jsonText(payload, window === "1d" ? 60 : window === "1w" ? 300 : 1800);
}

// ---------- computed: block times ----------

type BlockTimeWindow = "1d" | "7d" | "30d";
const BLOCK_TIME_WINDOWS: BlockTimeWindow[] = ["1d", "7d", "30d"];
const WINDOW_TO_SAMPLE: Record<BlockTimeWindow, Window> = { "1d": "1d", "7d": "1w", "30d": "1m" };
const DAY = 24 * 3600;

/** Intervals between consecutive heights in one chunk; timewarped headers are dropped. */
function intervalsFromChunk(chunk: BlockHeaderLite[]): number[] {
  const sorted = [...chunk].sort((a, b) => a.height - b.height);
  const out: number[] = [];
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].height !== sorted[i - 1].height + 1) continue;
    const dt = sorted[i].timestamp - sorted[i - 1].timestamp;
    if (dt >= 0 && dt < DAY) out.push(dt);
  }
  return out;
}

async function blockTimes(chain: UtxoChainMeta, url: URL): Promise<Response> {
  const perBlock = url.searchParams.get("mode") === "blocks";
  const window = (url.searchParams.get("window") ?? "7d") as BlockTimeWindow;
  if (!BLOCK_TIME_WINDOWS.includes(window)) {
    return errorResponse(`invalid window — use one of ${BLOCK_TIME_WINDOWS.join(", ")}`, 400);
  }
  const cacheKey = `${chain.id}:block-times:${window}:${perBlock ? "blocks" : "agg"}`;
  const stale = () => {
    const entry = lastGood(cacheKey, 30 * 60_000);
    return entry ? staleResponse(entry) : null;
  };

  let tip: number;
  try {
    tip = await fetchTipHeight(chain);
  } catch (e) {
    console.error(`[${chain.id}] tip lookup failed`, e);
    return stale() ?? errorResponse("Upstream unavailable", 502);
  }

  const base = {
    tipHeight: tip,
    computedAt: Math.floor(Date.now() / 1000),
    targetBlockTimeSec: chain.blockTimeSec,
  };

  if (perBlock) {
    // Walk backwards contiguously: each request starts just below the lowest
    // height the previous one returned, so no block is skipped.
    const TARGET_BLOCKS = 106;
    const byHeight = new Map<number, BlockHeaderLite>();
    let next = tip;
    for (let req = 0; req < 20 && byHeight.size < TARGET_BLOCKS && next >= 1; req++) {
      const chunk = await fetchBlocksAt(chain, next);
      if (chunk.length === 0) break;
      for (const b of chunk) byHeight.set(b.height, b);
      const lowest = Math.min(...chunk.map((b) => b.height));
      if (lowest >= next + 1) break;
      next = lowest - 1;
    }
    const blocks = [...byHeight.values()].sort((a, b) => a.height - b.height);
    // Only intervals between truly consecutive heights are measured.
    const series = blocks
      .slice(1)
      .map((b, i) => ({ b, prev: blocks[i] }))
      .filter(({ b, prev }) => b.height === prev.height + 1)
      .map(({ b, prev }) => ({
        timestamp: b.timestamp,
        height: b.height,
        avg: Math.max(0, b.timestamp - prev.timestamp),
      }))
      .filter((p) => p.avg < DAY);
    if (series.length === 0) {
      return stale() ?? errorResponse("no block data returned from backend", 502);
    }
    const all = series.map((p) => p.avg);
    const payload = JSON.stringify({
      window: "blocks",
      ...base,
      avgBlockTimeSec: all.reduce((a, b) => a + b, 0) / all.length,
      fastestSec: Math.min(...all),
      slowestSec: Math.max(...all),
      sampledIntervals: all.length,
      series,
    });
    rememberGood(cacheKey, payload);
    return jsonText(payload, 60);
  }

  const heights = sampleHeights(tip, WINDOW_TO_SAMPLE[window], chain.blockTimeSec);
  const chunks = (await mapWithConcurrency(heights, 8, (h) => fetchBlocksAt(chain, h))).filter(
    (c) => c.length > 1,
  );
  const all = chunks.flatMap(intervalsFromChunk);
  if (all.length === 0) {
    return stale() ?? errorResponse("no block data returned from backend", 502);
  }

  // One series point per sampled chunk.
  const series = chunks
    .map((chunk) => {
      const intervals = intervalsFromChunk(chunk);
      if (intervals.length === 0) return null;
      return {
        timestamp: Math.round(chunk.reduce((s, b) => s + b.timestamp, 0) / chunk.length),
        avg: intervals.reduce((a, b) => a + b, 0) / intervals.length,
        min: Math.min(...intervals),
        max: Math.max(...intervals),
      };
    })
    .filter((x): x is NonNullable<typeof x> => x != null)
    .sort((a, b) => a.timestamp - b.timestamp);

  const payload = JSON.stringify({
    window,
    ...base,
    avgBlockTimeSec: all.reduce((a, b) => a + b, 0) / all.length,
    fastestSec: Math.min(...all),
    slowestSec: Math.max(...all),
    sampledIntervals: all.length,
    series,
  });
  rememberGood(cacheKey, payload);
  return jsonText(payload, window === "1d" ? 120 : 600);
}

// ---------- computed: pool share ----------

/** Number of 15-block pages sampled across the window. */
const POOL_PAGES = 12;
/** Blocks inspected per sampled page. */
const POOL_PER_PAGE = 3;

/** Coinbase payout address for a block, or null if it cannot be resolved. */
async function coinbaseAddress(chain: UtxoChainMeta, hash: string): Promise<string | null> {
  const txs = await getJson<{ vout: { scriptpubkey_address?: string; value: number }[] }[]>(
    `${backendUrl(chain)}/block/${hash}/txs`,
  );
  const paid = txs?.[0]?.vout
    .filter((v) => v.scriptpubkey_address && v.value > 0)
    .sort((a, b) => b.value - a.value)[0];
  return paid?.scriptpubkey_address ?? null;
}

async function pools(chain: UtxoChainMeta, window: string): Promise<Response> {
  if (!POOL_WINDOWS.includes(window as PoolWindow)) {
    return errorResponse("Invalid window. Use 24h, 1w, or 1m.", 400);
  }
  const win = window as PoolWindow;

  let tip: number;
  try {
    tip = await fetchTipHeight(chain);
  } catch {
    return errorResponse("Upstream unavailable", 502);
  }

  const span = Math.floor(WINDOW_SECONDS[win] / chain.blockTimeSec);
  const step = Math.max(15, Math.floor(span / POOL_PAGES));
  const pageHeights = Array.from({ length: POOL_PAGES }, (_, i) =>
    Math.max(15, tip - i * step),
  ).filter((h, i, a) => a.indexOf(h) === i);

  const pages = await mapWithConcurrency(pageHeights, 6, (h) => fetchBlockPage(chain, h));
  const blocks = pages.flatMap((page) => page.slice(0, POOL_PER_PAGE));
  if (!blocks.length) return errorResponse("No block data available", 502);

  const addresses = await mapWithConcurrency(blocks, 6, (b) => coinbaseAddress(chain, b.id));
  const stats = await fetchPoolNetworkStats(chain).catch(() => null);

  return json(
    {
      window: win,
      pools: tallyPools(
        blocks.map((b, i) => ({ address: addresses[i], empty: b.tx_count <= 1 })),
        chain.knownPools,
      ),
      /** Blocks actually inspected (sampled across the window). */
      blockCount: blocks.length,
      /** Blocks estimated to exist in the full window. */
      windowBlockCount: span,
      sampled: true,
      lastEstimatedHashrate: stats?.networkHashrate ?? null,
      tipHeight: tip,
      computedAt: Math.floor(Date.now() / 1000),
      method: "coinbase payout address attribution over a sampled block set",
    },
    600,
  );
}

// ---------- computed: retarget and fees (chains whose backend assumes Bitcoin's) ----------

async function difficultyAdjustment(chain: UtxoChainMeta): Promise<Response> {
  const window = chain.retargetBlocks;
  let tip: number;
  let tipBlock: BlockHeaderLite | undefined;
  let epochStart: BlockHeaderLite | undefined;
  try {
    tip = await fetchTipHeight(chain);
    const start = tip - (tip % window);
    const [tipPage, startPage] = await Promise.all([
      fetchBlocksAt(chain, tip),
      fetchBlocksAt(chain, Math.max(0, start)),
    ]);
    tipBlock = tipPage.find((b) => b.height === tip);
    epochStart = startPage.find((b) => b.height === start);
  } catch (e) {
    console.error(`[${chain.id}] difficulty adjustment lookup failed`, e);
    return errorResponse("Upstream unavailable", 502);
  }
  if (!tipBlock || !epochStart) return errorResponse("Upstream unavailable", 502);

  const previousRetarget = tip - (tip % window);
  const nextRetargetHeight = previousRetarget + window;
  const progressBlocks = Math.max(1, tip - previousRetarget);
  const remainingBlocks = Math.max(0, nextRetargetHeight - tip);
  const elapsed = Math.max(1, tipBlock.timestamp - epochStart.timestamp);
  const timeAvg = elapsed / progressBlocks;
  const expectedElapsed = progressBlocks * chain.blockTimeSec;
  const remainingTime = Math.round(remainingBlocks * timeAvg);

  return json(
    {
      progressPercent: (progressBlocks / window) * 100,
      difficultyChange: (expectedElapsed / elapsed - 1) * 100,
      estimatedRetargetDate: Math.round(Date.now() / 1000 + remainingTime),
      remainingBlocks,
      remainingTime,
      previousRetarget,
      nextRetargetHeight,
      timeAvg,
      timeOffset: Math.round(elapsed - expectedElapsed),
    },
    60,
  );
}

function pickFee(estimates: Record<string, number>, keys: string[], fallback = 1): number {
  for (const key of keys) {
    const value = estimates[key];
    if (Number.isFinite(value) && value > 0) return Math.max(1, Math.ceil(value));
  }
  return fallback;
}

async function feesRecommended(chain: UtxoChainMeta): Promise<Response> {
  const estimates = await getJson<Record<string, number>>(`${backendUrl(chain)}/fee-estimates`);
  if (!estimates || typeof estimates !== "object") {
    return errorResponse("Upstream unavailable", 502);
  }
  const minimumFee = pickFee(estimates, ["1008", "504", "144", "20", "10", "6", "3", "2", "1"]);
  return json(
    {
      fastestFee: pickFee(estimates, ["1", "2", "3"], minimumFee),
      halfHourFee: pickFee(estimates, ["3", "2", "4", "6"], minimumFee),
      hourFee: pickFee(estimates, ["6", "10", "20"], minimumFee),
      economyFee: pickFee(estimates, ["144", "504", "1008", "20"], minimumFee),
      minimumFee,
    },
    15,
  );
}

// ---------- supply, price, Omni ----------

async function supply(chain: UtxoChainMeta): Promise<Response> {
  const data = await getJson<{
    computed_at: number;
    indexed_tip: number;
    circulating_sats: number;
    circulating: number;
    address_count: number;
    utxo_count: number;
  }>(`${indexerUrl(chain)}/v1/address/_supply`);
  if (!data) return errorResponse("Upstream supply unavailable", 502);
  return json(
    {
      height: data.indexed_tip,
      circulating: data.circulating,
      circulating_sats: data.circulating_sats,
      address_count: data.address_count,
      utxo_count: data.utxo_count,
      computed_at: data.computed_at,
      source: "indexer:utxo-set",
      note: `Sum of every unspent output currently tracked by the ${chain.name} indexer.`,
    },
    30,
  );
}

async function price(chain: UtxoChainMeta): Promise<Response> {
  const quote = await getPrice(chain);
  if (!quote) return errorResponse("Price unavailable", 503);
  return json(quote, 60);
}

/** mempool.space-compatible shape. -1 is that API's own "no price" value. */
async function prices(chain: UtxoChainMeta): Promise<Response> {
  const quote = await getPrice(chain);
  return json({ time: Math.floor(Date.now() / 1000), USD: quote?.usd ?? -1 }, 30);
}

/** Legacy mobile-app shape: GET /v1/default → { price }. */
export async function legacyPriceDefault(chain: UtxoChainMeta): Promise<Response> {
  const quote = await getPrice(chain);
  if (!quote) return errorResponse("unavailable", 503);
  return json({ price: quote.usd, updatedAt: quote.updatedAt, source: quote.source }, 60);
}

async function omniTx(chain: UtxoChainMeta, txid: string): Promise<Response> {
  if (!HEX64.test(txid)) return errorResponse("Invalid txid", 400);
  let res: Response;
  try {
    res = await fetch(`${backendUrl(chain)}/v1/tx/${txid}`, {
      signal: AbortSignal.timeout(15_000),
    });
  } catch (e) {
    console.error(`[${chain.id}] omni tx lookup failed`, { txid, error: e });
    return errorResponse("Upstream unavailable", 502);
  }
  if (!res.ok) return errorResponse(`Upstream ${res.status}`, res.status);
  const tx = (await res.json()) as { vout: Array<{ scriptpubkey: string }> };
  const decoded = tx.vout.map((v) => decodeOpReturn(v.scriptpubkey)).find((d) => d.kind === "omni");
  // The decoder carries token amounts as bigint, which JSON cannot hold.
  const body = decoded ? { omni: decoded } : { omni: null, message: "No Omni payload detected" };
  return new Response(
    JSON.stringify(body, (_key, value) => (typeof value === "bigint" ? value.toString() : value)),
    {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "public, max-age=10, s-maxage=10",
        ...CORS_HEADERS,
      },
    },
  );
}

// ---------- routing ----------

/** Cache lifetime for a forwarded path, by how fast its answer changes. */
function cacheSecondsFor(p: string): number {
  if (/^\/(?:block|block-height)\//.test(p)) return p.endsWith("/txs") ? 30 : 60;
  if (/^\/tx\/[^/]+\/hex$/.test(p)) return 60;
  if (/^\/tx\/[^/]+\/status$/.test(p)) return 5;
  if (/^\/blocks\/tip\//.test(p)) return 5;
  if (/^\/blocks\/\d+$/.test(p)) return 30;
  if (/^\/(?:address|mempool)(?:\/|$)/.test(p)) return 5;
  if (/^\/(?:fee-estimates|fees\/)/.test(p)) return 15;
  if (/^\/mining\//.test(p)) return 60;
  return 10;
}

/** Reject malformed identifiers here, with a clear message, instead of upstream. */
function invalidIdentifier(p: string): string | null {
  const [, head, id] = p.split("/");
  if (!id) return null;
  if (head === "address" && !id.startsWith("_") && !ADDRESS.test(id)) return "Invalid address";
  if (head === "tx" && !HEX64.test(id)) return "Invalid txid";
  if (head === "block" && !HEX64.test(id)) return "Invalid hash";
  if (head === "block-height" && !HEIGHT.test(id)) return "Invalid height";
  if (head === "blocks" && id !== "tip" && !HEIGHT.test(id)) return "Invalid height";
  return null;
}

/**
 * Answer a request for `/<chain>/api<rest>`. `rest` starts with "/" (or is
 * empty for the API root, which the route sends to the docs page).
 */
export async function handleUtxoApi(
  chain: UtxoChainMeta,
  rest: string,
  request: Request,
): Promise<Response> {
  const url = new URL(request.url);
  if (rest.length > 300 || !SAFE_PATH.test(rest) || rest.includes("..")) {
    return errorResponse("Not found", 404);
  }
  // /api/v1/x and /api/x are the same resource; `p` is the path without /v1.
  const p = rest.startsWith("/v1/") ? rest.slice(3) : rest;

  if (request.method === "POST") {
    if (p === "/tx") {
      let body: string;
      try {
        body = await boundedText(request, MAX_BROADCAST_BYTES);
      } catch (e) {
        if (e instanceof RangeError) return errorResponse("Body too large", 413);
        throw e;
      }
      return proxyPost(chain, rest, body, request.headers.get("content-type"));
    }
    if (p === "/public/notify") return sendTelegramNotice(request);
    return errorResponse("Method not allowed", 405);
  }
  if (request.method !== "GET" && request.method !== "HEAD") {
    return errorResponse("Method not allowed", 405);
  }

  // Computed here.
  if (p === "/mining/hashrate") return hashrate(chain, url);
  if (p === "/block-times") return blockTimes(chain, url);
  if (p.startsWith("/mining/pools/")) return pools(chain, p.slice("/mining/pools/".length));
  if (p === "/supply") return supply(chain);
  if (p === "/price" || p === "/public/price") return price(chain);
  if (p === "/prices" || p === "/public/v1-prices") return prices(chain);
  if (p.startsWith("/omni/tx/")) return omniTx(chain, p.slice("/omni/tx/".length));
  if (p === "/difficulty-adjustment" && chain.retargetSource === "headers") {
    return difficultyAdjustment(chain);
  }
  if (p === "/fees/recommended" && chain.feeSource === "estimates") return feesRecommended(chain);

  // Indexer-backed extras with bounded parameters.
  if (p === "/richlist") {
    const limit = clampInt(url.searchParams.get("limit"), 100, 1, 500);
    return proxy(chain, `/address/_richlist?limit=${limit}`, { cacheSeconds: 60, indexer: true });
  }
  // Token routes exist only where the indexer runs an Omni scanner. Without
  // it the backend would read "_tokens" as an address and answer an empty one.
  if (!chain.omniTokens && /^\/address\/(?:_tokens?|_omni)(?:\/|$)|\/token(?:s|-txs)$/.test(p)) {
    return errorResponse("Token indexing is not available on this chain", 404);
  }
  const token = /^\/address\/_token\/([^/]+)$/.exec(p);
  if (token) {
    if (!/^\d{1,6}$/.test(token[1])) return errorResponse("Invalid property id", 400);
    const limit = clampInt(url.searchParams.get("limit"), 100, 1, 1000);
    return proxy(chain, `/v1/address/_token/${token[1]}?limit=${limit}`, { cacheSeconds: 10 });
  }
  const history = /^\/address\/([^/]+)\/balance-history$/.exec(p);
  if (history) {
    if (!ADDRESS.test(history[1])) return errorResponse("Invalid address", 400);
    const bucket = url.searchParams.get("bucket") === "hour" ? "hour" : "day";
    const limit = clampInt(url.searchParams.get("limit"), 400, 1, 5000);
    return proxy(chain, `${rest}?bucket=${bucket}&limit=${limit}`, { cacheSeconds: 30 });
  }

  // Everything else is the backend's own Esplora / mempool route.
  const invalid = invalidIdentifier(p);
  if (invalid) return errorResponse(invalid, 400);
  const query = url.search.slice(1);
  const suffix = query && SAFE_QUERY.test(query) ? `?${query}` : "";
  return proxy(chain, `${rest}${suffix}`, { cacheSeconds: cacheSecondsFor(p) });
}
