import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip } from "recharts";
import { type BlockSummary, type UtxoApi } from "@/lib/utxo/esplora";
import { StatTile } from "@/components/utxo/StatTile";
import { NetworkDifficultyChart } from "@/components/utxo/NetworkDifficultyChart";
import { formatNumber, formatCoin, shortHash, timeAgo } from "@/lib/utxo/format";
import { useUtxo } from "@/lib/utxo/use-utxo";
import { chainHead } from "@/lib/head";

const POOL_COLORS = [
  "var(--color-primary)",
  "var(--color-fee-5)",
  "var(--color-fee-4)",
  "var(--color-fee-3)",
  "var(--color-fee-2)",
  "var(--color-fee-1)",
  "var(--color-accent)",
  "var(--color-success)",
];

export const Route = createFileRoute("/$chain/mining")({
  head: ({ params }) =>
    chainHead(params.chain, (c) => ({
      title: `Mining — ${c.ticker} Mempool`,
      description: `${c.name} mining: network hashrate, difficulty adjustment, pool distribution, and recent blocks.`,
    })),
  component: MiningPage,
});

// Pull a window of recent blocks by walking /v1/blocks pages (15 each).
async function fetchRecentBlocks(api: UtxoApi, pages: number): Promise<BlockSummary[]> {
  const all: BlockSummary[] = [];
  let cursor: number | undefined = undefined;
  for (let i = 0; i < pages; i++) {
    const batch: BlockSummary[] = await api.blocksV1(cursor);
    if (!batch.length) break;
    all.push(...batch);
    const last = batch[batch.length - 1];
    cursor = last.height - 1;
    if (cursor < 0) break;
  }
  return all;
}

function MiningPage() {
  const { chain, api } = useUtxo();
  const diff = useQuery({
    queryKey: [chain.id, "mempool", "difficulty"],
    queryFn: () => api.difficultyAdjustment(),
    refetchInterval: 60_000,
    retry: 0,
  });

  // ~10 pages × 15 = ~150 recent blocks (~7.5h at 3-minute blocks). Enough for a
  // meaningful pool breakdown without hammering the backend.
  const recent = useQuery({
    queryKey: [chain.id, "mining", "recent-blocks", 10],
    queryFn: () => fetchRecentBlocks(api, 10),
    refetchInterval: 120_000,
    staleTime: 60_000,
  });

  const blocks = recent.data ?? [];

  // ----- pool distribution -----
  // The API attributes each sampled block to its coinbase payout address, so
  // this works without the backend's own pool indexing.
  const pools = useQuery({
    queryKey: [chain.id, "mining", "pools", "24h"],
    queryFn: () => api.poolRanking24h(),
    refetchInterval: 300_000,
    staleTime: 120_000,
    retry: 1,
  });
  const poolStats = (pools.data?.pools ?? []).map((p) => ({ name: p.name, blocks: p.blockCount }));
  const totalBlocks = pools.data?.blockCount ?? 0;

  // ----- reward stats -----
  const rewardStats = (() => {
    if (!blocks.length) return null;
    const rewards = blocks.map((b) => b.extras?.reward ?? 0).filter((r) => r > 0);
    const fees = blocks.map((b) => b.extras?.totalFees).filter((f): f is number => f != null);
    // null = the backend reports no reward data for these blocks, which is
    // not the same as a reward of zero.
    const avg = (arr: number[]) =>
      arr.length ? arr.reduce((s, x) => s + x, 0) / arr.length : null;
    return {
      avgReward: avg(rewards),
      avgFees: avg(fees),
      sampleSize: blocks.length,
    };
  })();

  return (
    <div className="max-w-7xl mx-auto px-4 py-6 space-y-6">
      <div>
        <h1 className="font-display text-3xl">Mining</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Who's mining {chain.ticker} right now, how fast, and what's next.
          {totalBlocks > 0 && (
            <>
              {" "}
              Pool distribution from{" "}
              <span className="font-mono text-foreground">{totalBlocks}</span> blocks sampled over
              the last 24 hours.
            </>
          )}
        </p>
      </div>

      {/* Difficulty / next retarget */}
      <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-3">
        <StatTile
          label="Retarget progress"
          value={diff.data ? `${diff.data.progressPercent.toFixed(1)}%` : "—"}
          hint={diff.data ? `${diff.data.remainingBlocks} blocks left` : ""}
        />
        <StatTile
          label="Expected change"
          value={
            diff.data
              ? `${diff.data.difficultyChange >= 0 ? "+" : ""}${diff.data.difficultyChange.toFixed(2)}%`
              : "—"
          }
          hint="next adjustment"
        />
        <StatTile
          label="Avg block time"
          value={diff.data?.timeAvg ? `${(diff.data.timeAvg / 60).toFixed(2)} min` : "—"}
          hint="target 3 min"
        />
        <StatTile
          label="ETA"
          value={
            diff.data && diff.data.remainingTime > 0
              ? `~${Math.round(diff.data.remainingTime / 3600)}h`
              : "—"
          }
          hint="to next retarget"
        />
      </div>

      {/* Hashrate chart with selector */}
      <NetworkDifficultyChart />

      <div className="grid lg:grid-cols-3 gap-6">
        {/* Pool distribution donut */}
        <div className="lg:col-span-2 rounded-md bg-surface-2 border border-border p-4">
          <h2 className="font-display text-sm uppercase tracking-widest text-muted-foreground mb-3">
            Pool distribution
          </h2>
          {pools.isLoading ? (
            <div className="h-72 flex items-center justify-center text-xs text-muted-foreground">
              Sampling the last 24 hours of blocks…
            </div>
          ) : pools.isError || poolStats.length === 0 ? (
            <div className="h-72 flex items-center justify-center text-xs text-muted-foreground">
              Pool distribution is unavailable right now.
            </div>
          ) : (
            <div className="grid md:grid-cols-2 gap-4 items-center">
              <div className="h-64">
                <ResponsiveContainer>
                  <PieChart>
                    <Pie
                      data={poolStats.slice(0, 8).map((p) => ({ name: p.name, value: p.blocks }))}
                      dataKey="value"
                      nameKey="name"
                      innerRadius={55}
                      outerRadius={95}
                      paddingAngle={2}
                    >
                      {poolStats.slice(0, 8).map((_, i) => (
                        <Cell key={i} fill={POOL_COLORS[i % POOL_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{
                        background: "var(--color-popover)",
                        border: "1px solid var(--color-border)",
                        borderRadius: 6,
                        fontFamily: "var(--font-mono)",
                        fontSize: 11,
                      }}
                      formatter={(v: number, n: string) => [`${v} blocks`, n]}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="space-y-1 font-mono text-xs">
                {poolStats.slice(0, 8).map((p, i) => {
                  const pct = totalBlocks > 0 ? (p.blocks / totalBlocks) * 100 : 0;
                  return (
                    <div
                      key={p.name}
                      className="flex items-center justify-between gap-2 px-1 py-0.5"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="size-2 flex-shrink-0 rounded-sm"
                          style={{ background: POOL_COLORS[i % POOL_COLORS.length] }}
                        />
                        <span className="truncate">{p.name}</span>
                      </div>
                      <div className="flex items-center gap-2 flex-shrink-0">
                        <span className="text-muted-foreground">{p.blocks}</span>
                        <span className="text-foreground w-12 text-right">{pct.toFixed(1)}%</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Reward summary */}
        <div className="rounded-md bg-surface-2 border border-border p-4">
          <h2 className="font-display text-sm uppercase tracking-widest text-muted-foreground mb-3">
            Block rewards
          </h2>
          {rewardStats ? (
            <div className="space-y-3">
              <div>
                <div className="text-[10px] uppercase tracking-widest text-muted-foreground">
                  Avg reward
                </div>
                <div className="font-mono text-2xl text-foreground">
                  {rewardStats.avgReward == null ? (
                    <span className="text-muted-foreground">—</span>
                  ) : (
                    <>
                      {formatCoin(Math.round(rewardStats.avgReward))}{" "}
                      <span className="text-sm text-muted-foreground">{chain.ticker}</span>
                    </>
                  )}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-widest text-muted-foreground">
                  Avg fees / block
                </div>
                <div className="font-mono text-lg text-foreground">
                  {rewardStats.avgFees == null ? (
                    <span className="text-muted-foreground">—</span>
                  ) : (
                    <>
                      {formatCoin(Math.round(rewardStats.avgFees))}{" "}
                      <span className="text-xs text-muted-foreground">{chain.ticker}</span>
                    </>
                  )}
                </div>
              </div>
              <div className="pt-2 border-t border-border text-[11px] text-muted-foreground">
                Sampled over last{" "}
                <span className="font-mono text-foreground">{rewardStats.sampleSize}</span> blocks.
              </div>
            </div>
          ) : (
            <div className="text-xs text-muted-foreground">Loading…</div>
          )}
        </div>
      </div>

      {/* Recent blocks table */}
      <div>
        <div className="flex items-center justify-between mb-3">
          <h2 className="font-display text-sm uppercase tracking-widest text-muted-foreground">
            Recent blocks
          </h2>
          <Link
            to="/$chain/blocks"
            params={{ chain: chain.id }}
            className="text-[11px] text-muted-foreground hover:text-primary"
          >
            view all blocks →
          </Link>
        </div>
        <div className="rounded-md bg-surface-2 border border-border overflow-hidden">
          <table className="w-full text-xs">
            <thead className="text-[10px] uppercase tracking-widest text-muted-foreground">
              <tr className="border-b border-border">
                <th className="text-left px-3 py-2">Height</th>
                <th className="text-left px-3 py-2">Age</th>
                <th className="text-left px-3 py-2">Pool</th>
                <th className="text-left px-3 py-2">Txs</th>
                <th className="text-left px-3 py-2">Reward</th>
                <th className="text-left px-3 py-2">Hash</th>
              </tr>
            </thead>
            <tbody className="font-mono">
              {blocks.slice(0, 15).map((b) => (
                <tr key={b.id} className="border-b border-border last:border-b-0 hover:bg-muted/30">
                  <td className="px-3 py-2">
                    <Link
                      to="/$chain/block/$hash"
                      params={{ chain: chain.id, hash: b.id }}
                      className="text-primary hover:underline"
                    >
                      {formatNumber(b.height)}
                    </Link>
                  </td>
                  <td className="px-3 py-2 text-muted-foreground">{timeAgo(b.timestamp)}</td>
                  <td className="px-3 py-2">{b.extras?.pool?.name ?? "—"}</td>
                  <td className="px-3 py-2">{b.tx_count}</td>
                  <td className="px-3 py-2">
                    {b.extras?.reward != null ? formatCoin(b.extras.reward) : "—"}
                  </td>
                  <td className="px-3 py-2">
                    <Link
                      to="/$chain/block/$hash"
                      params={{ chain: chain.id, hash: b.id }}
                      className="text-muted-foreground hover:text-primary"
                    >
                      {shortHash(b.id)}
                    </Link>
                  </td>
                </tr>
              ))}
              {!blocks.length && !recent.isLoading && (
                <tr>
                  <td colSpan={6} className="px-3 py-6 text-center text-muted-foreground">
                    No blocks loaded.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
