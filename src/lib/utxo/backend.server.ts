// Server-side access to a UTXO chain's self-hosted backend: the mempool API
// and the address indexer that run on the node box behind nginx
// (infra/txc-stack, infra/isk-stack). Everything the browser reads goes
// through here, so the public API, the pages and their caching all agree and
// the backend host can move without touching the client.

import { CORS_HEADERS, errorResponse } from "@/lib/api/cors";
import type { UtxoChainMeta } from "@/lib/chains";
import type { BlockHeaderLite } from "./hashrate";

function envUrl(name: string): string | null {
  const value = process.env[name]?.trim();
  return value ? value.replace(/\/+$/, "") : null;
}

/** Mempool backend base URL, ending in /api. Override with TXC_API_URL / ISK_API_URL. */
export function backendUrl(chain: UtxoChainMeta): string {
  return envUrl(`${chain.ticker}_API_URL`) ?? chain.defaultBackend;
}

/**
 * Address indexer base URL (rich list, supply, address extras). The same host
 * as the backend unless TXC_INDEXER_URL / ISK_INDEXER_URL says otherwise.
 */
export function indexerUrl(chain: UtxoChainMeta): string {
  return envUrl(`${chain.ticker}_INDEXER_URL`) ?? backendUrl(chain);
}

const ACCEPT = { Accept: "application/json, text/plain, */*" };

/**
 * Forward a GET to the backend and hand the body back with public CORS
 * headers and a short cache. Content-Type passes through so plain-text
 * endpoints (tip height) stay plain text. Failures are never cached.
 */
export async function proxy(
  chain: UtxoChainMeta,
  path: string,
  opts: { cacheSeconds?: number; indexer?: boolean } = {},
): Promise<Response> {
  const url = `${opts.indexer ? indexerUrl(chain) : backendUrl(chain)}${path}`;
  const attempt = () =>
    fetch(url, {
      headers: ACCEPT,
      redirect: "manual",
      // Never hang on an unresponsive upstream endpoint.
      signal: AbortSignal.timeout(15_000),
    });
  let res: Response;
  try {
    res = await attempt();
    // A read is safe to repeat: two spaced retries ride out a backend blip
    // (the node's RPC queue saturates briefly when a page walks many blocks).
    for (const wait of [300, 900]) {
      if (res.status < 500) break;
      await new Promise((r) => setTimeout(r, wait));
      res = await attempt();
    }
  } catch (e) {
    console.error(`[${chain.id}] backend fetch failed`, { path, error: e });
    return errorResponse("Upstream unavailable", 502);
  }
  // The backend redirects routes it does not implement to its website.
  if (res.status >= 300 && res.status < 400) return errorResponse("Not found", 404);
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    return new Response(body || res.statusText, {
      status: res.status,
      headers: {
        "Content-Type": res.headers.get("content-type") || "text/plain",
        "Cache-Control": "no-store",
        ...CORS_HEADERS,
      },
    });
  }
  const seconds = opts.cacheSeconds ?? 10;
  return new Response(await res.arrayBuffer(), {
    status: 200,
    headers: {
      "Content-Type": res.headers.get("content-type") || "application/json",
      "Cache-Control": `public, max-age=${seconds}, s-maxage=${seconds}`,
      ...CORS_HEADERS,
    },
  });
}

/** Forward a POST body (transaction broadcast) to the backend. */
export async function proxyPost(
  chain: UtxoChainMeta,
  path: string,
  body: string,
  contentType: string | null,
): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(`${backendUrl(chain)}${path}`, {
      method: "POST",
      headers: { "Content-Type": contentType || "text/plain", ...ACCEPT },
      body,
      redirect: "manual",
      signal: AbortSignal.timeout(20_000),
    });
  } catch (e) {
    console.error(`[${chain.id}] backend POST failed`, { path, error: e });
    return errorResponse("Upstream unavailable", 502);
  }
  return new Response(await res.arrayBuffer(), {
    status: res.status,
    headers: {
      "Content-Type": res.headers.get("content-type") || "text/plain",
      "Cache-Control": "no-store",
      ...CORS_HEADERS,
    },
  });
}

// ---------- helpers for the endpoints computed here ----------

/**
 * GET with a short timeout and a couple of retries. Upstream blips (a
 * saturated RPC queue, a brief nginx reload) must not blank a chart. Returns
 * null when the answer will not get better by retrying.
 */
export async function fetchWithRetry(
  url: string,
  { tries = 3, timeoutMs = 8000 }: { tries?: number; timeoutMs?: number } = {},
): Promise<Response | null> {
  for (let attempt = 0; attempt < tries; attempt++) {
    try {
      const res = await fetch(url, { headers: ACCEPT, signal: AbortSignal.timeout(timeoutMs) });
      if (res.ok) return res;
      // 4xx will not fix itself; only retry server-side and transport failures.
      if (res.status < 500) return null;
    } catch {
      // network error or timeout: retry
    }
    if (attempt < tries - 1) await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
  }
  return null;
}

export async function getJson<T>(url: string, timeoutMs = 8000): Promise<T | null> {
  try {
    const res = await fetch(url, { headers: ACCEPT, signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

/** Run `fn` over `items` with at most `limit` in flight, to be polite to the backend. */
export async function mapWithConcurrency<T, U>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<U>,
): Promise<U[]> {
  const out: U[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      for (;;) {
        const index = next++;
        if (index >= items.length) return;
        out[index] = await fn(items[index]);
      }
    }),
  );
  return out;
}

export interface ApiBlock {
  id: string;
  height: number;
  timestamp: number;
  difficulty: number;
  tx_count: number;
}

/** The 15 blocks ending at `height`, as the backend's /v1/blocks/:height returns them. */
export async function fetchBlockPage(chain: UtxoChainMeta, height: number): Promise<ApiBlock[]> {
  const res = await fetchWithRetry(`${backendUrl(chain)}/v1/blocks/${height}`);
  if (!res) return [];
  try {
    const blocks = (await res.json()) as ApiBlock[];
    return Array.isArray(blocks) ? blocks : [];
  } catch {
    return [];
  }
}

export async function fetchBlocksAt(
  chain: UtxoChainMeta,
  height: number,
): Promise<BlockHeaderLite[]> {
  return (await fetchBlockPage(chain, height)).map((b) => ({
    height: b.height,
    timestamp: b.timestamp,
    difficulty: b.difficulty,
  }));
}

export async function fetchTipHeight(chain: UtxoChainMeta): Promise<number> {
  const res = await fetchWithRetry(`${backendUrl(chain)}/v1/blocks/tip/height`, {
    timeoutMs: 6000,
  });
  if (!res) throw new Error("tip unavailable");
  const height = Number((await res.text()).trim());
  if (!Number.isSafeInteger(height) || height <= 0) throw new Error("tip invalid");
  return height;
}
