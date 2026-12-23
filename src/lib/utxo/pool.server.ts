// Live network stats from the Honest Money pool (yiimp-style /api/currencies).
//
// The pool tracks difficulty and target spacing continuously, so its
// network_hashrate is a steadier headline figure than a block-header
// estimate. It is used for "now" on chains that opt in (chains.ts
// poolHashrate); history is always chain-derived, and the chain estimate is
// the fallback whenever the pool does not answer.

import type { UtxoChainMeta } from "@/lib/chains";

const POOL_APIS = [
  "https://pool.honest.money/api/currencies",
  "https://pool.texitcoin.org/api/currencies",
];

export interface PoolNetworkStats {
  /** Network hashrate in H/s. */
  networkHashrate: number;
  difficulty: number;
  height: number;
  reward: number | null;
  blocks24h: number | null;
  poolWorkers: number | null;
}

async function fetchOne(
  url: string,
  chain: UtxoChainMeta,
  timeoutMs: number,
): Promise<PoolNetworkStats | null> {
  const res = await fetch(url, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) return null;
  // The endpoint prefixes its JSON with whitespace, and some deployments
  // emit a stray BOM: slice from the first brace.
  const text = await res.text();
  const start = text.indexOf("{");
  if (start < 0) return null;
  const json = JSON.parse(text.slice(start)) as Record<string, unknown>;
  const coin = json[chain.ticker] as Record<string, unknown> | undefined;
  if (!coin) return null;

  const num = (v: unknown) => {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? n : null;
  };

  const difficulty = num(coin.difficulty) ?? 0;
  // Prefer the pool's published figure; if it reports 0 (some yiimp builds
  // never populate it), derive it from difficulty and target spacing.
  const hashrate =
    num(coin.network_hashrate) ??
    (difficulty > 0 ? (difficulty * 2 ** 32) / chain.blockTimeSec : null);
  if (!hashrate) return null;

  return {
    networkHashrate: hashrate,
    difficulty,
    height: num(coin.height) ?? 0,
    reward: num(coin.reward),
    blocks24h: num(coin["24h_blocks"]),
    poolWorkers: Number.isFinite(Number(coin.workers)) ? Number(coin.workers) : null,
  };
}

/** Pool stats for a chain, or null when the chain does not use them or no host answers. */
export async function fetchPoolNetworkStats(
  chain: UtxoChainMeta,
  timeoutMs = 4000,
): Promise<PoolNetworkStats | null> {
  if (!chain.poolHashrate) return null;
  for (const url of POOL_APIS) {
    try {
      const stats = await fetchOne(url, chain, timeoutMs);
      if (stats) return stats;
    } catch {
      // try the next host
    }
  }
  return null;
}
