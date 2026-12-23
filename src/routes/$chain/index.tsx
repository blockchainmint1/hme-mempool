import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useMempoolFeed } from "@/lib/utxo/feed";
import { MempoolBlocksViz } from "@/components/utxo/MempoolBlocksViz";
import { ConfirmedBlocksStrip } from "@/components/utxo/ConfirmedBlocksStrip";
import { FeeGauge } from "@/components/utxo/FeeGauge";
import { StatTile } from "@/components/utxo/StatTile";
import { SearchBar } from "@/components/SearchBar";
import { NetworkDifficultyChart } from "@/components/utxo/NetworkDifficultyChart";
import { BlockTimeChart } from "@/components/utxo/BlockTimeChart";
import { formatBytes, formatNumber, formatCoin, shortHash, timeAgo } from "@/lib/utxo/format";
import { Activity, Clock, Zap } from "lucide-react";
import { useUtxo } from "@/lib/utxo/use-utxo";
import { chainHead } from "@/lib/head";

export const Route = createFileRoute("/$chain/")({
  head: ({ params }) =>
    chainHead(params.chain, (c) => ({
      title: `${c.ticker} Mempool — Live ${c.name} Block Explorer`,
      description: `Live ${c.name} mempool, projected blocks, fee estimator, and recent blocks.`,
    })),
  component: Dashboard,
});

function Dashboard() {
  const { chain, api } = useUtxo();
  const feed = useMempoolFeed(chain.id);
  const diff = useQuery({
    queryKey: [chain.id, "mempool", "difficulty"],
    queryFn: () => api.difficultyAdjustment(),
    refetchInterval: 60_000,
    retry: 0,
  });

  const dot =
    feed.status === "polling"
      ? "bg-success"
      : feed.status === "stale"
        ? "bg-warning"
        : "bg-muted-foreground";

  return (
    <div className="max-w-7xl mx-auto px-4 py-6 space-y-6">
      {/* Hero / search */}
      <section className="rounded-xl bg-surface border border-border p-6 md:p-10 shadow-card relative overflow-hidden">
        <div className="relative">
          <div className="flex items-center gap-2 text-xs uppercase tracking-widest text-muted-foreground">
            <span className={`size-2 rounded-full ${dot} animate-pulse-dot`} />
            {feed.status === "polling" && "Live · refreshes every 10s"}
            {feed.status === "connecting" && "Connecting…"}
            {feed.status === "stale" && "Feed unavailable · showing last known values"}
            {feed.tipHeight != null && (
              <span className="ml-2 font-mono text-foreground">
                tip {formatNumber(feed.tipHeight)}
              </span>
            )}
          </div>
          <h1 className="font-display text-4xl md:text-5xl font-bold mt-2 text-balance">
            {chain.name} <span className="text-primary">mempool</span>, right now.
          </h1>
          <p className="mt-2 text-sm md:text-base text-muted-foreground max-w-2xl">
            Real-time view of the {chain.ticker} chain — projected next blocks, fees, Omni-Layer
            token activity, and the address/tx/block you came here to find.
          </p>
          <div className="mt-6">
            <SearchBar size="lg" />
          </div>
        </div>
      </section>

      <NetworkDifficultyChart />

      <BlockTimeChart />

      {/* Mempool + confirmed strips */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="min-w-0">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-display text-sm uppercase tracking-widest text-muted-foreground flex items-center gap-2">
              <Zap className="size-4 text-primary" /> Mempool · projected blocks
            </h2>
            <Link
              to="/$chain/mempool"
              params={{ chain: chain.id }}
              className="text-[11px] text-muted-foreground hover:text-primary font-medium"
            >
              {feed.mempool
                ? `${formatNumber(feed.mempool.count)} txs waiting →`
                : "view mempool →"}
            </Link>
          </div>
          <MempoolBlocksViz blocks={feed.mempoolBlocks} />
        </div>
        <div className="min-w-0">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-display text-sm uppercase tracking-widest text-muted-foreground flex items-center gap-2">
              <Activity className="size-4 text-info" /> Recent confirmed blocks
            </h2>
            <Link
              to="/$chain/blocks"
              params={{ chain: chain.id }}
              className="text-[11px] text-muted-foreground hover:text-primary font-medium"
            >
              view all →
            </Link>
          </div>
          <ConfirmedBlocksStrip blocks={feed.blocks} />
        </div>
      </section>

      {/* Stats + fees */}
      <section className="grid md:grid-cols-3 lg:grid-cols-5 gap-3">
        <StatTile
          label="Tip height"
          value={feed.tipHeight != null ? formatNumber(feed.tipHeight) : "—"}
          hint={feed.blocks[0] ? timeAgo(feed.blocks[0].timestamp) : ""}
        />
        <StatTile
          label="Mempool size"
          value={feed.mempool ? formatNumber(feed.mempool.count) + " tx" : "—"}
          hint={feed.mempool ? formatBytes(feed.mempool.vsize) : ""}
        />
        <StatTile
          label="Difficulty"
          value={feed.blocks[0]?.difficulty ? feed.blocks[0].difficulty.toExponential(3) : "—"}
          hint={
            diff.data
              ? `${diff.data.progressPercent.toFixed(1)}% · ${diff.data.remainingBlocks} blocks left`
              : ""
          }
        />
        <StatTile
          label="Next retarget"
          value={
            diff.data
              ? `${diff.data.difficultyChange >= 0 ? "+" : ""}${diff.data.difficultyChange.toFixed(2)}%`
              : "—"
          }
          hint={
            diff.data && diff.data.remainingTime > 0
              ? `in ~${Math.round(diff.data.remainingTime / 3600)}h`
              : ""
          }
        />
        <StatTile label={chain.origin.label} value={chain.origin.value} hint={chain.origin.hint} />
      </section>

      <section className="grid lg:grid-cols-3 gap-6">
        <div className="lg:col-span-1">
          <FeeGauge fees={feed.fees} />
        </div>
        <div className="lg:col-span-2 rounded-md bg-surface-2 border border-border p-4">
          <h3 className="font-display text-base uppercase tracking-wide mb-2">
            What you're looking at
          </h3>
          <p className="text-sm text-muted-foreground leading-relaxed">
            The colored boxes on the left are{" "}
            <strong className="text-foreground">projected blocks</strong> — transactions currently
            in the mempool, bucketed by fee rate. The strip on the right is the most recent{" "}
            <strong className="text-foreground">confirmed blocks</strong>. Click any block to see
            its txs, click any tx to see inputs/outputs, and paste a {chain.ticker} address
            (starting with <span className="font-mono">{chain.addressPrefix}</span> or{" "}
            <span className="font-mono">{chain.bech32Hrp}1</span>) in the search bar to see history.{" "}
            <strong className="text-foreground">Omni-Layer</strong> token operations (anything using
            an <span className="font-mono">"omni"</span> OP_RETURN) are decoded automatically on the
            transaction page.
          </p>
        </div>
      </section>

      <RecentTransactions />
    </div>
  );
}

function RecentTransactions() {
  const { chain, api } = useUtxo();
  const recent = useQuery({
    queryKey: [chain.id, "mempool", "recent", "home"],
    queryFn: () => api.mempoolRecent(),
    refetchInterval: 10_000,
    retry: 0,
  });

  return (
    <section>
      <div className="flex items-center justify-between mb-3">
        <h2 className="font-display text-sm uppercase tracking-widest text-muted-foreground flex items-center gap-2">
          <Clock className="size-4 text-info" /> Recent transactions
        </h2>
        <Link
          to="/$chain/mempool"
          params={{ chain: chain.id }}
          className="text-[11px] text-muted-foreground hover:text-primary font-medium"
        >
          view all in mempool →
        </Link>
      </div>
      {recent.isLoading ? (
        <div className="text-sm text-muted-foreground">Loading…</div>
      ) : !recent.data?.length ? (
        <div className="bg-surface-2 border border-border rounded-md p-6 text-sm text-muted-foreground text-center">
          No recent unconfirmed transactions.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-1.5">
          {recent.data.slice(0, 12).map((t) => {
            const feeRate = t.vsize > 0 ? t.fee / t.vsize : 0;
            return (
              <Link
                key={t.txid}
                to="/$chain/tx/$txid"
                params={{ chain: chain.id, txid: t.txid }}
                className="bg-surface-2 border border-border rounded-md px-3 py-2 hover:border-primary/60 transition-colors flex min-w-0 items-center justify-between gap-3 text-xs"
              >
                <span className="min-w-0 truncate font-mono">{shortHash(t.txid, 14, 14)}</span>
                <div className="flex flex-shrink-0 items-center gap-2 font-mono sm:gap-4">
                  <span className="text-muted-foreground hidden sm:inline">{t.vsize} vB</span>
                  <span className="text-info">{feeRate.toFixed(2)} sat/vB</span>
                  <span className="text-foreground">
                    {formatCoin(t.value)} {chain.ticker}
                  </span>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </section>
  );
}
