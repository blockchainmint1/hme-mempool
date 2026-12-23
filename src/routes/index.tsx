import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight } from "lucide-react";
import { ChainMark, chainTextClass } from "@/components/Logo";
import { PathLink } from "@/components/PathLink";
import { RecordLink } from "@/components/RecordLink";
import { SearchBar } from "@/components/SearchBar";
import { TimeAgo } from "@/components/TimeAgo";
import { CHAINS, CHAIN_IDS, type ChainId, type UtxoChainId } from "@/lib/chains";
import { shortHash } from "@/lib/format";
import { utxoApi } from "@/lib/utxo/esplora";
import { zcu } from "@/lib/zcu/api";
import { weiToGwei } from "@/lib/zcu/format";

export const Route = createFileRoute("/")({
  component: Hub,
});

const REFRESH_MS = 15_000;

interface FeedBlock {
  chain: ChainId;
  height: number;
  hash: string;
  time: number;
  txCount: number;
}

/** One chain's headline numbers in a common shape. null = not known yet. */
interface Snapshot {
  height: number;
  lastBlockTime: number;
  pending: number | null;
  /** What the next block costs, already formatted with its unit. */
  fee: string | null;
  blocks: FeedBlock[];
}

type ChainState =
  | { status: "ready"; data: Snapshot; stale: boolean }
  | { status: "loading" }
  | { status: "unavailable" };

function useUtxoSnapshot(chain: UtxoChainId): ChainState {
  const api = utxoApi(chain);
  const blocks = useQuery({
    queryKey: [chain, "hub", "blocks"],
    queryFn: () => api.blocksV1(),
    refetchInterval: REFRESH_MS,
  });
  const mempool = useQuery({
    queryKey: [chain, "hub", "mempool"],
    queryFn: () => api.mempool(),
    refetchInterval: REFRESH_MS,
  });
  const fees = useQuery({
    queryKey: [chain, "hub", "fees"],
    queryFn: () => api.feesRecommended(),
    refetchInterval: REFRESH_MS,
  });
  const list = blocks.data;
  if (!list?.length) return { status: blocks.isError ? "unavailable" : "loading" };
  return {
    status: "ready",
    stale: blocks.isError,
    data: {
      height: list[0].height,
      lastBlockTime: list[0].timestamp,
      // A failed refresh must not leave an old count looking current.
      pending: mempool.isError ? null : (mempool.data?.count ?? null),
      fee: fees.isError || !fees.data ? null : `${fees.data.fastestFee} sat/vB`,
      blocks: list.map((b) => ({
        chain,
        height: b.height,
        hash: b.id,
        time: b.timestamp,
        txCount: b.tx_count,
      })),
    },
  };
}

function useZcuSnapshot(): ChainState {
  const blocks = useQuery({
    queryKey: ["zcu", "hub", "blocks"],
    queryFn: () => zcu.recentBlocks(15),
    refetchInterval: REFRESH_MS,
  });
  const mempool = useQuery({
    queryKey: ["zcu", "hub", "mempool"],
    queryFn: () => zcu.mempool(),
    refetchInterval: REFRESH_MS,
  });
  const info = useQuery({
    queryKey: ["zcu", "hub", "chain"],
    queryFn: () => zcu.chainInfo(),
    refetchInterval: REFRESH_MS,
  });
  const list = blocks.data;
  if (!list?.length) return { status: blocks.isError ? "unavailable" : "loading" };
  const gwei = info.isError || !info.data ? null : weiToGwei(info.data.gasPriceWei);
  return {
    status: "ready",
    stale: blocks.isError,
    data: {
      height: list[0].number,
      lastBlockTime: list[0].timestamp,
      pending: mempool.isError ? null : (mempool.data?.pending ?? null),
      fee:
        gwei == null
          ? null
          : `${gwei.toLocaleString("en-US", { maximumFractionDigits: gwei < 10 ? 2 : 0 })} gwei`,
      blocks: list.map((b) => ({
        chain: "zcu",
        height: b.number,
        hash: b.hash,
        time: b.timestamp,
        txCount: b.txCount,
      })),
    },
  };
}

const CARD_ACCENT: Record<ChainId, string> = {
  txc: "hover:border-txc focus-visible:border-txc",
  isk: "hover:border-isk focus-visible:border-isk",
  zcu: "hover:border-zcu focus-visible:border-zcu",
};
const BAR: Record<ChainId, string> = { txc: "bg-txc", isk: "bg-isk", zcu: "bg-zcu" };

function Hub() {
  const states: Record<ChainId, ChainState> = {
    txc: useUtxoSnapshot("txc"),
    isk: useUtxoSnapshot("isk"),
    zcu: useZcuSnapshot(),
  };

  const feed = CHAIN_IDS.flatMap((id) => {
    const s = states[id];
    return s.status === "ready" ? s.data.blocks : [];
  })
    .sort((a, b) => b.time - a.time || a.chain.localeCompare(b.chain))
    .slice(0, 12);

  return (
    <div className="mx-auto max-w-7xl space-y-14 px-4 py-10 sm:py-16">
      <section className="mx-auto max-w-3xl space-y-6 text-center">
        <span className="label-eyebrow">honest.money · mempool</span>
        <h1 className="font-display text-4xl font-semibold uppercase leading-[1.05] tracking-tight sm:text-6xl">
          Three chains.
          <br />
          <span className="text-primary">Watch them move.</span>
        </h1>
        <p className="mx-auto max-w-xl text-muted-foreground">
          Pending transactions, next blocks, fees and mining for TEXITcoin, Iskander Coin and Zero
          Chill Units. Paste any block, transaction or address and it opens on the chain it belongs
          to.
        </p>
        <div className="mx-auto max-w-2xl text-left">
          <SearchBar size="lg" />
        </div>
      </section>

      <section aria-label="Chains" className="grid gap-4 lg:grid-cols-3">
        {CHAIN_IDS.map((id) => (
          <ChainCard key={id} id={id} state={states[id]} />
        ))}
      </section>

      <section className="space-y-3">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="label-eyebrow">Latest blocks · all chains</h2>
          <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
            refreshes every 15s
          </span>
        </div>
        <div className="overflow-x-auto border border-border bg-card">
          <table className="w-full min-w-[34rem] text-sm">
            <thead>
              <tr className="border-b border-border text-left">
                <th className="label-eyebrow px-4 py-2.5 font-semibold">Chain</th>
                <th className="label-eyebrow px-4 py-2.5 font-semibold">Height</th>
                <th className="label-eyebrow px-4 py-2.5 font-semibold">Hash</th>
                <th className="label-eyebrow px-4 py-2.5 text-right font-semibold">Txs</th>
                <th className="label-eyebrow px-4 py-2.5 text-right font-semibold">Age</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {feed.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-muted-foreground">
                    {CHAIN_IDS.every((id) => states[id].status === "unavailable")
                      ? "Block feeds are unavailable right now. Nothing on chain has changed; try again in a minute."
                      : "Loading the latest blocks…"}
                  </td>
                </tr>
              ) : (
                feed.map((b) => (
                  <tr key={`${b.chain}-${b.hash}`} className="hover:bg-secondary/50">
                    <td className="px-4 py-2.5">
                      <span className="inline-flex items-center gap-2 font-mono text-xs font-semibold">
                        <ChainMark chain={b.chain} className="size-4" />
                        {CHAINS[b.chain].ticker}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 font-mono tabular-nums">
                      <RecordLink
                        chain={b.chain}
                        kind="block"
                        id={b.hash}
                        className={`hover:underline ${chainTextClass(b.chain)}`}
                      >
                        {b.height.toLocaleString("en-US")}
                      </RecordLink>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-xs text-muted-foreground">
                      {shortHash(b.hash, 10, 8)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">{b.txCount}</td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right text-muted-foreground">
                      <TimeAgo unix={b.time} />
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function ChainCard({ id, state }: { id: ChainId; state: ChainState }) {
  const chain = CHAINS[id];
  const data = state.status === "ready" ? state.data : null;
  const dash = state.status === "loading" ? "…" : "—";
  return (
    <PathLink
      path={`/${id}`}
      className={`group relative flex flex-col gap-5 border border-border bg-card p-5 transition-colors ${CARD_ACCENT[id]}`}
    >
      <span className={`absolute inset-x-0 top-0 h-0.5 ${BAR[id]}`} aria-hidden />
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <ChainMark chain={id} className="size-9" />
          <div>
            <h2 className="text-lg font-semibold leading-tight tracking-tight">{chain.name}</h2>
            <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
              {chain.ticker} · {chain.descriptor}
            </p>
          </div>
        </div>
        <ArrowRight
          className={`mt-1 size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 ${chainTextClass(id)}`}
          aria-hidden
        />
      </div>
      <p className="text-sm text-muted-foreground">{chain.tagline}</p>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-t border-border pt-4">
        <Stat
          label={chain.family === "evm" ? "Pending in txpool" : "Unconfirmed txs"}
          value={data?.pending != null ? data.pending.toLocaleString("en-US") : dash}
        />
        <Stat
          label={chain.family === "evm" ? "Gas price" : "Next-block fee"}
          value={data?.fee ?? dash}
        />
        <Stat label="Block height" value={data ? data.height.toLocaleString("en-US") : dash} />
        <Stat label="Last block" value={data ? <TimeAgo unix={data.lastBlockTime} /> : dash} />
      </dl>
      {state.status === "unavailable" && (
        <p className="font-mono text-xs text-destructive">
          Live data is unavailable right now. The chain's pages still open.
        </p>
      )}
      {state.status === "ready" && state.stale && (
        <p className="font-mono text-xs text-warning">
          The last refresh failed; these are the last known values.
        </p>
      )}
    </PathLink>
  );
}

function Stat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <dt className="label-eyebrow">{label}</dt>
      <dd className="mt-1 font-mono text-base tabular-nums text-foreground">{value}</dd>
    </div>
  );
}
