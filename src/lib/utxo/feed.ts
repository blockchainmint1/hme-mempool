// Live feed for a UTXO chain's dashboard and mempool pages.
//
// Polls this app's own REST endpoints every 10 seconds: the same endpoints
// the /blocks page reads, so the dashboard can never disagree with it. A
// field is only overwritten when its request succeeded; a failed poll keeps
// the last known value and reports the feed as stale instead of blanking it.

import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { UtxoChainId } from "@/lib/chains";
import { utxoApi } from "./esplora";
import type { BlockSummary, FeeRecommendations, MempoolBlock, MempoolInfo } from "./esplora";

export type FeedStatus = "connecting" | "polling" | "stale";

export interface MempoolFeedSnapshot {
  tipHeight: number | null;
  blocks: BlockSummary[];
  mempool: MempoolInfo | null;
  mempoolBlocks: MempoolBlock[];
  fees: FeeRecommendations | null;
  status: FeedStatus;
  lastTick: number;
}

const EMPTY: MempoolFeedSnapshot = {
  tipHeight: null,
  blocks: [],
  mempool: null,
  mempoolBlocks: [],
  fees: null,
  status: "connecting",
  lastTick: 0,
};

/** Merge by height (newest data wins per height), newest first. Stale
 *  sources can never push the strip backwards. */
function mergeBlocks(prev: BlockSummary[], incoming: BlockSummary[]): BlockSummary[] {
  const byHeight = new Map<number, BlockSummary>();
  for (const b of prev) byHeight.set(b.height, b);
  for (const b of incoming) if (b && typeof b.height === "number") byHeight.set(b.height, b);
  const sorted = [...byHeight.values()].sort((a, b) => b.height - a.height);
  const top = sorted[0]?.height ?? 0;
  // Drop anything far below the tip (e.g. a stale feed's old list).
  return sorted.filter((b) => top - b.height < 15).slice(0, 15);
}

export function useMempoolFeed(chain: UtxoChainId): MempoolFeedSnapshot {
  const [snap, setSnap] = useState<MempoolFeedSnapshot>(EMPTY);
  const qc = useQueryClient();
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    let cancelled = false;
    const api = utxoApi(chain);
    let lastTip = 0;
    setSnap(EMPTY);

    async function pullAll() {
      return Promise.allSettled([
        api.tipHeight(),
        // v1 includes extras.medianFee / totalFees / pool — needed by the
        // confirmed-blocks strip. Fall back to the plain endpoint if 404.
        api.blocksV1().catch(() => api.recentBlocks()),
        api.mempool(),
        api.mempoolBlocks(),
        api.feesRecommended(),
      ]);
    }

    async function poll() {
      const [tip, blocks, mempool, mempoolBlocks, fees] = await pullAll();
      if (cancelled) return;
      setSnap((prev) => ({
        ...prev,
        // Only overwrite a field when its fetch succeeded — otherwise keep
        // the last-known value so a single flaky upstream call doesn't blank
        // the mempool UI ("blip then empty" bug on intermittent 502s).
        tipHeight:
          tip.status === "fulfilled"
            ? Math.max(Number(tip.value) || 0, prev.tipHeight ?? 0)
            : prev.tipHeight,
        blocks:
          blocks.status === "fulfilled" ? mergeBlocks(prev.blocks, blocks.value) : prev.blocks,
        mempool: mempool.status === "fulfilled" ? mempool.value : prev.mempool,
        mempoolBlocks:
          mempoolBlocks.status === "fulfilled" ? mempoolBlocks.value : prev.mempoolBlocks,
        fees: fees.status === "fulfilled" ? fees.value : prev.fees,
        lastTick: Date.now(),
        // Stale only when the whole poll failed; one flaky call is absorbed above.
        status: [tip, blocks, mempool, mempoolBlocks, fees].some((r) => r.status === "fulfilled")
          ? "polling"
          : "stale",
      }));
      // Refresh tx/address queries that may have flipped, but only on a new
      // block and never after a failed poll.
      if (tip.status === "fulfilled" && Number(tip.value) > lastTip) {
        if (lastTip > 0) qc.invalidateQueries({ queryKey: [chain, "mempool"], exact: false });
        lastTip = Number(tip.value);
      }
    }

    function startPolling() {
      if (pollRef.current) return;
      poll();
      pollRef.current = setInterval(poll, 10_000);
    }

    function stopPolling() {
      if (pollRef.current) {
        clearInterval(pollRef.current);
        pollRef.current = null;
      }
    }

    startPolling();

    return () => {
      cancelled = true;
      stopPolling();
    };
  }, [qc, chain]);

  return snap;
}
