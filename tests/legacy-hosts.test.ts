import { describe, expect, test } from "bun:test";
import { legacyAction, legacyChainForHost } from "../src/lib/legacy-hosts";

const act = (host: string, path: string, search = "", method = "GET") =>
  legacyAction(host, path, search, method);

describe("legacy single-chain hosts", () => {
  test("hosts map to their chain", () => {
    expect(legacyChainForHost("mempool.texitcoin.org")).toBe("txc");
    expect(legacyChainForHost("price.texitcoin.org")).toBe("txc");
    expect(legacyChainForHost("MEMPOOL.ISKANDERCOIN.COM:443")).toBe("isk");
    expect(legacyChainForHost("mempool.zerochill.com")).toBe("zcu");
    expect(legacyChainForHost("scan.zerochill.com")).toBe("zcu");
    expect(legacyChainForHost("mempool.honest.money")).toBeNull();
    expect(legacyChainForHost("localhost:3000")).toBeNull();
    expect(legacyChainForHost(null)).toBeNull();
  });

  test("the canonical host is never touched", () => {
    expect(act("mempool.honest.money", "/txc/block/abc")).toEqual({ type: "pass" });
    expect(act("mempool.honest.money", "/api/v1/blocks")).toEqual({ type: "pass" });
  });

  test("API paths keep answering on the old host", () => {
    expect(act("mempool.texitcoin.org", "/api/v1/blocks/tip/height")).toEqual({
      type: "rewrite",
      pathname: "/txc/api/v1/blocks/tip/height",
    });
    expect(act("mempool.iskandercoin.com", "/api/address/Kabc/utxo")).toEqual({
      type: "rewrite",
      pathname: "/isk/api/address/Kabc/utxo",
    });
    expect(act("mempool.zerochill.com", "/api/v1/chain")).toEqual({
      type: "rewrite",
      pathname: "/zcu/api/v1/chain",
    });
    // The mobile app's price endpoint.
    expect(act("price.texitcoin.org", "/v1/default")).toEqual({
      type: "rewrite",
      pathname: "/txc/v1/default",
    });
    // Transaction broadcast is a POST and must be rewritten, not redirected.
    expect(act("mempool.texitcoin.org", "/api/v1/tx", "", "POST")).toEqual({
      type: "rewrite",
      pathname: "/txc/api/v1/tx",
    });
  });

  test("the Etherscan-style endpoint stays in place on the EVM hosts", () => {
    expect(act("scan.zerochill.com", "/api", "?module=account&action=balance")).toEqual({
      type: "rewrite",
      pathname: "/zcu/api",
    });
    // On the UTXO hosts the bare /api opens the documentation.
    expect(act("mempool.texitcoin.org", "/api")).toEqual({
      type: "redirect",
      location: "https://mempool.honest.money/txc/docs",
    });
  });

  test("pages move permanently to the canonical URL, keeping path and query", () => {
    expect(act("mempool.texitcoin.org", "/")).toEqual({
      type: "redirect",
      location: "https://mempool.honest.money/txc",
    });
    expect(act("mempool.iskandercoin.com", "/tx/abc")).toEqual({
      type: "redirect",
      location: "https://mempool.honest.money/isk/tx/abc",
    });
    expect(act("mempool.zerochill.com", "/verify", "?address=0xabc")).toEqual({
      type: "redirect",
      location: "https://mempool.honest.money/zcu/verify?address=0xabc",
    });
    // Retired scan.zerochill.com page shapes are resolved by the /zcu catch-all.
    expect(act("scan.zerochill.com", "/address/0xabc/tokens")).toEqual({
      type: "redirect",
      location: "https://mempool.honest.money/zcu/address/0xabc/tokens",
    });
  });

  test("site-wide and already-prefixed paths are not double-prefixed", () => {
    expect(act("mempool.texitcoin.org", "/privacy")).toEqual({
      type: "redirect",
      location: "https://mempool.honest.money/privacy",
    });
    expect(act("mempool.texitcoin.org", "/isk/mempool")).toEqual({
      type: "redirect",
      location: "https://mempool.honest.money/isk/mempool",
    });
    expect(act("mempool.texitcoin.org", "/txc/api/v1/blocks")).toEqual({ type: "pass" });
  });

  test("static files and non-GET page requests pass through", () => {
    expect(act("mempool.texitcoin.org", "/assets/index-abc.js")).toEqual({ type: "pass" });
    expect(act("mempool.texitcoin.org", "/favicon.svg")).toEqual({ type: "pass" });
    expect(act("mempool.texitcoin.org", "/mempool", "", "POST")).toEqual({ type: "pass" });
  });
});
