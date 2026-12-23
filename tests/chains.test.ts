import { describe, expect, test } from "bun:test";
import {
  CANONICAL_ORIGIN,
  CHAINS,
  CHAIN_IDS,
  UTXO_CHAINS,
  chainFromPath,
  chainPath,
  isChainId,
  isUtxoChainId,
  sectionFromPath,
} from "../src/lib/chains";
import { restGroups } from "../src/lib/docs/utxo-api-spec";
import { tallyPools } from "../src/lib/utxo/pools";
import { sampleHeights } from "../src/lib/utxo/hashrate";

describe("chain registry", () => {
  test("every chain is complete", () => {
    expect(CANONICAL_ORIGIN).toBe("https://mempool.honest.money");
    for (const id of CHAIN_IDS) {
      const c = CHAINS[id];
      expect(c.id).toBe(id);
      expect(c.legacyHosts.length).toBeGreaterThan(0);
      expect(c.nav[0].section).toBe("");
      expect(c.explorer).toMatch(/^https:\/\/explorer\.honest\.money\//);
    }
  });
  test("UTXO backends are https and never this site", () => {
    for (const c of Object.values(UTXO_CHAINS)) {
      expect(c.defaultBackend).toMatch(/^https:\/\/[a-z0-9.-]+\/api$/);
      expect(c.defaultBackend).not.toContain("honest.money");
      expect(c.legacyHosts).not.toContain(new URL(c.defaultBackend).host);
    }
  });
  test("legacy hosts are unique across chains", () => {
    const hosts = CHAIN_IDS.flatMap((id) => CHAINS[id].legacyHosts);
    expect(new Set(hosts).size).toBe(hosts.length);
  });
  test("address formats never overlap between UTXO chains", () => {
    for (const [id, c] of Object.entries(UTXO_CHAINS)) {
      expect(c.addressPatterns.some((p) => p.test(c.examples.address))).toBe(true);
      for (const [other, o] of Object.entries(UTXO_CHAINS)) {
        if (other === id) continue;
        expect(o.addressPatterns.some((p) => p.test(c.examples.address))).toBe(false);
      }
    }
  });
  test("a manifesto link is only shown where the page exists", () => {
    for (const c of Object.values(UTXO_CHAINS)) {
      expect(c.nav.every((n) => n.section !== "manifesto" || c.manifesto)).toBe(true);
    }
  });
  test("untrusted chain input is validated", () => {
    expect(isChainId("zcu")).toBe(true);
    expect(isChainId("btc")).toBe(false);
    expect(isUtxoChainId("zcu")).toBe(false);
    expect(isUtxoChainId("__proto__")).toBe(false);
    expect(isUtxoChainId("isk")).toBe(true);
  });
  test("paths resolve to chain and section", () => {
    expect(chainFromPath("/txc/block/abc")).toBe("txc");
    expect(chainFromPath("/ZCU")).toBe("zcu");
    expect(chainFromPath("/search")).toBeNull();
    expect(sectionFromPath("/isk/mempool")).toBe("mempool");
    expect(chainPath("txc", "")).toBe("/txc");
    expect(chainPath("zcu", "blocks")).toBe("/zcu/blocks");
  });
});

describe("API reference", () => {
  test("token endpoints are only documented where the indexer scans tokens", () => {
    for (const c of Object.values(UTXO_CHAINS)) {
      const paths = restGroups(c).flatMap((g) => g.endpoints.map((e) => e.path));
      expect(paths.some((p) => p.includes("/_tokens"))).toBe(c.omniTokens);
      expect(paths).toContain("/api/v1/fees/recommended");
      expect(new Set(paths).size).toBe(paths.length);
    }
  });
});

describe("mining helpers", () => {
  test("pool tally attributes blocks to known payout addresses", () => {
    const known = UTXO_CHAINS.txc.knownPools;
    const [address] = Object.keys(known);
    const tally = tallyPools(
      [
        { address, empty: false },
        { address, empty: true },
        { address: "Tsomeoneelse", empty: false },
        { address: null, empty: false },
      ],
      known,
    );
    const top = tally[0];
    expect(top.blockCount).toBe(2);
    expect(top.emptyBlocks).toBe(1);
    expect(top.name).toBe(known[address].name);
    expect(tally.reduce((n, p) => n + p.blockCount, 0)).toBe(4);
  });
  test("hashrate sample heights start at the tip and stay inside the chain", () => {
    const heights = sampleHeights(100_000, "1w", 180);
    expect(heights[0]).toBe(100_000);
    expect(heights.length).toBeLessThanOrEqual(61);
    expect(heights.every((h, i) => i === 0 || h < heights[i - 1])).toBe(true);
    // A window longer than the chain never asks for heights below the first page.
    expect(sampleHeights(50, "1y", 180).every((h) => h > 15)).toBe(true);
  });
});
