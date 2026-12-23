import { createServerFn } from "@tanstack/react-start";
import { UTXO_CHAINS, type ChainId, type UtxoChainId } from "./chains";
import {
  classifyQuery,
  MAX_QUERY_LENGTH,
  type Classified,
  type SearchHit,
  type SearchResult,
} from "./search";
import { backendUrl } from "./utxo/backend.server";
import { getBlock, getTx } from "./zcu/chain";

// Resolve a query against every chain it could belong to, in parallel.
// A chain that fails to answer is reported as unavailable, never as a miss.

type Probe<T> = { state: "hit"; data: T } | { state: "miss" } | { state: "down" };

async function probe<T>(url: string, as: "json" | "text" = "json"): Promise<Probe<T>> {
  try {
    const r = await fetch(url, {
      headers: { accept: as === "json" ? "application/json" : "text/plain" },
      redirect: "manual",
      signal: AbortSignal.timeout(6000),
    });
    if (r.status === 400 || r.status === 404) return { state: "miss" };
    if (!r.ok) return { state: "down" };
    if (as === "text") return { state: "hit", data: (await r.text()).trim() as T };
    // A 200 that is not JSON is a website fallback, not a record.
    if (!(r.headers.get("content-type") ?? "").includes("json")) return { state: "miss" };
    return { state: "hit", data: (await r.json()) as T };
  } catch {
    return { state: "down" };
  }
}

/** Wrap a node call: null is a miss, a throw means the node could not be asked. */
async function ask<T>(call: () => Promise<T | null>): Promise<Probe<T>> {
  try {
    const data = await call();
    return data == null ? { state: "miss" } : { state: "hit", data };
  } catch {
    return { state: "down" };
  }
}

type ChainOutcome = { hits: SearchHit[]; down: boolean };

interface UtxoBlock {
  id: string;
  height: number;
  timestamp: number;
}
interface UtxoTx {
  txid: string;
  status?: { block_height?: number; block_time?: number };
}

async function searchUtxo(chain: UtxoChainId, c: Classified): Promise<ChainOutcome> {
  const base = `${backendUrl(UTXO_CHAINS[chain])}/v1`;
  if (c.kind === "address") {
    // bech32 addresses are canonically lowercase.
    const id = /^[a-z]{2,5}1/i.test(c.query) ? c.query.toLowerCase() : c.query;
    return { hits: [{ chain, type: "address", id }], down: false };
  }
  if (c.kind === "height") {
    const r = await probe<string>(`${base}/block-height/${c.query}`, "text");
    if (r.state === "hit" && /^[0-9a-f]{64}$/.test(r.data)) {
      return {
        hits: [{ chain, type: "block", id: r.data, height: Number(c.query) }],
        down: false,
      };
    }
    return { hits: [], down: r.state === "down" };
  }
  const [block, tx] = await Promise.all([
    probe<UtxoBlock>(`${base}/block/${c.query}`),
    probe<UtxoTx>(`${base}/tx/${c.query}`),
  ]);
  const hits: SearchHit[] = [];
  if (block.state === "hit" && block.data?.id) {
    hits.push({
      chain,
      type: "block",
      id: block.data.id,
      height: block.data.height,
      time: block.data.timestamp,
    });
  }
  if (tx.state === "hit" && tx.data?.txid) {
    hits.push({
      chain,
      type: "tx",
      id: tx.data.txid,
      height: tx.data.status?.block_height,
      time: tx.data.status?.block_time,
    });
  }
  return { hits, down: !hits.length && (block.state === "down" || tx.state === "down") };
}

async function searchZcu(c: Classified): Promise<ChainOutcome> {
  if (c.kind === "address") {
    return { hits: [{ chain: "zcu", type: "address", id: c.query }], down: false };
  }
  if (c.kind === "height") {
    const r = await ask(() => getBlock(c.query));
    if (r.state === "hit") {
      return {
        hits: [
          {
            chain: "zcu",
            type: "block",
            id: r.data.hash,
            height: r.data.number,
            time: r.data.timestamp,
          },
        ],
        down: false,
      };
    }
    return { hits: [], down: r.state === "down" };
  }
  // EVM hashes carry a 0x prefix; accept a bare hash too.
  const hash = c.query.startsWith("0x") ? c.query : `0x${c.query}`;
  const [block, tx] = await Promise.all([ask(() => getBlock(hash)), ask(() => getTx(hash))]);
  const hits: SearchHit[] = [];
  if (block.state === "hit") {
    hits.push({
      chain: "zcu",
      type: "block",
      id: block.data.hash,
      height: block.data.number,
      time: block.data.timestamp,
    });
  }
  if (tx.state === "hit") {
    hits.push({
      chain: "zcu",
      type: "tx",
      id: tx.data.hash,
      height: tx.data.blockNumber ?? undefined,
      time: tx.data.timestamp ?? undefined,
    });
  }
  return { hits, down: !hits.length && (block.state === "down" || tx.state === "down") };
}

export async function runSearch(input: string): Promise<SearchResult> {
  const c = classifyQuery(input);
  const result: SearchResult = { query: c.query, kind: c.kind, hits: [], unavailable: [] };
  const outcomes = await Promise.all(
    c.chains.map(
      async (chain): Promise<[ChainId, ChainOutcome]> => [
        chain,
        chain === "zcu" ? await searchZcu(c) : await searchUtxo(chain, c),
      ],
    ),
  );
  for (const [chain, outcome] of outcomes) {
    result.hits.push(...outcome.hits);
    if (outcome.down) result.unavailable.push(chain);
  }
  return result;
}

export const resolveSearch = createServerFn({ method: "GET" })
  .inputValidator((input: { q: string }) => ({
    q: String(input?.q ?? "").slice(0, MAX_QUERY_LENGTH),
  }))
  .handler(async ({ data }): Promise<SearchResult> => runSearch(data.q));
