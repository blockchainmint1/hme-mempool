// Release check, never imported by application code. Boots the production
// build exactly as the server runs it (`node .output/server/index.mjs`) and
// verifies live reads, search routing and legacy hosts on every chain.
import { existsSync } from "node:fs";

const entry = ".output/server/index.mjs";
if (!existsSync(entry)) {
  throw new Error("No production build. Run bun run build before bun run smoke.");
}

const port = 8798;
const base = `http://127.0.0.1:${port}`;
const child = Bun.spawn(["node", entry], {
  env: { ...process.env, PORT: String(port), HOST: "127.0.0.1", NODE_ENV: "production" },
  stdout: "inherit",
  stderr: "inherit",
});

function read(path: string, init: RequestInit = {}): Promise<Response> {
  return fetch(`${base}${path}`, {
    redirect: "manual",
    signal: AbortSignal.timeout(30_000),
    ...init,
  });
}

async function checkedRead(path: string, init: RequestInit = {}): Promise<Response> {
  const response = await read(path, init);
  if (response.status !== 200) throw new Error(`${path} returned HTTP ${response.status}`);
  return response;
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const onHost = (host: string): RequestInit => ({ headers: { "x-forwarded-host": host } });

try {
  let ready = false;
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error("Server exited before readiness.");
    try {
      // A real HTTP response, even 404, proves the runtime is listening.
      await fetch(`${base}/__smoke_readiness`, { signal: AbortSignal.timeout(1000) });
      ready = true;
      break;
    } catch {
      await Bun.sleep(250);
    }
  }
  if (!ready) throw new Error("Server did not start within 60 seconds.");

  // ── Hub ──
  const hubResponse = await checkedRead("/");
  const hub = await hubResponse.text();
  assert(hub.includes("Watch them move"), "Hub did not render.");
  assert(
    hubResponse.headers.get("x-content-type-options") === "nosniff" &&
      (hubResponse.headers.get("content-security-policy") ?? "").includes("object-src 'none'"),
    "Security headers are missing from the hub.",
  );

  // ── Bitcoin-style chains ──
  const utxoBlock: Record<string, { id: string; height: number }> = {};
  for (const chain of ["txc", "isk"]) {
    const api = `/${chain}/api/v1`;
    const blocks = await (await checkedRead(`${api}/blocks`)).json();
    assert(
      Array.isArray(blocks) && blocks.length && Number.isSafeInteger(blocks[0]?.height),
      `${chain}: invalid or empty block feed.`,
    );
    utxoBlock[chain] = blocks[0];
    const tip = await (await checkedRead(`${api}/blocks/tip/height`)).text();
    assert(/^\d+$/.test(tip.trim()), `${chain}: tip height is not numeric.`);
    // The Esplora form without /v1 is the same resource.
    const tipHash = await (await checkedRead(`/${chain}/api/blocks/tip/hash`)).text();
    assert(/^[0-9a-f]{64}$/.test(tipHash.trim()), `${chain}: tip hash is malformed.`);

    const mempool = await (await checkedRead(`${api}/mempool`)).json();
    assert(Number.isSafeInteger(mempool.count), `${chain}: invalid mempool feed.`);
    const fees = await (await checkedRead(`${api}/fees/recommended`)).json();
    assert(fees.fastestFee >= fees.minimumFee && fees.minimumFee > 0, `${chain}: invalid fees.`);
    const retarget = await (await checkedRead(`${api}/difficulty-adjustment`)).json();
    assert(
      retarget.progressPercent >= 0 && retarget.progressPercent <= 100,
      `${chain}: invalid retarget progress.`,
    );
    const hashrate = await (await checkedRead(`${api}/mining/hashrate?window=1d`)).json();
    assert(hashrate.currentHashrate > 0, `${chain}: hashrate is not positive.`);
    const times = await (await checkedRead(`${api}/block-times?window=1d`)).json();
    assert(times.targetBlockTimeSec === 180, `${chain}: wrong block-time target.`);
    const pools = await (await checkedRead(`${api}/mining/pools/24h`)).json();
    assert(Array.isArray(pools.pools) && pools.blockCount > 0, `${chain}: empty pool ranking.`);
    const supply = await (await checkedRead(`${api}/supply`)).json();
    assert(supply.circulating > 0, `${chain}: supply is not positive.`);
    const rich = await (await checkedRead(`${api}/richlist?limit=3`)).json();
    assert(rich.entries?.length === 3, `${chain}: richlist did not honour the limit.`);

    // The mempool.space price shape always answers; -1 means "no quote".
    const prices = await (await checkedRead(`${api}/prices`)).json();
    assert(typeof prices.USD === "number", `${chain}: price shape is wrong.`);
    // The detailed price is either a real quote or an honest 503, never a zero.
    const price = await read(`${api}/price`);
    assert(
      price.status === 503 || (price.status === 200 && (await price.json()).usd > 0),
      `${chain}: price endpoint returned neither a quote nor unavailable.`,
    );

    // Invalid input is rejected here, not forwarded.
    assert((await read(`${api}/tx/not-a-txid`)).status === 400, `${chain}: bad txid accepted.`);
    assert((await read(`${api}/block-height/abc`)).status === 400, `${chain}: bad height.`);
    const empty = await read(`${api}/tx`, { method: "POST", body: "" });
    assert(empty.status >= 400 && empty.status < 500, `${chain}: empty broadcast not rejected.`);
    const errors = await read(`${api}/tx/not-a-txid`);
    assert(
      (errors.headers.get("cache-control") ?? "").includes("no-store"),
      `${chain}: an error response is cacheable.`,
    );

    // The bare API root opens the documentation.
    const root = await read(`/${chain}/api`);
    assert(
      root.status === 302 && root.headers.get("location")?.endsWith(`/${chain}/docs`),
      `${chain}: API root does not lead to the docs.`,
    );

    for (const page of ["", "/mempool", "/blocks", "/mining", "/graphs", "/richlist", "/docs"]) {
      const html = await (await checkedRead(`/${chain}${page}`)).text();
      assert(html.includes(`data-chain="${chain}"`), `${chain}${page}: chain theme not applied.`);
    }
  }
  // Chain-specific surface comes from the registry, not from copy-paste.
  await checkedRead("/isk/manifesto");
  assert((await read("/txc/manifesto")).status === 404, "txc: manifesto page should not exist.");
  await checkedRead("/txc/api/v1/address/_tokens");
  assert(
    (await read("/isk/api/v1/address/_tokens")).status === 404,
    "isk: token routes should not exist.",
  );

  // ── EVM chain ──
  const chain = await (await checkedRead("/zcu/api/v1/chain")).json();
  assert(chain.chainId === 90031273 && chain.tipHeight > 0, "zcu: wrong chain or empty tip.");
  const zcuBlocks = await (await checkedRead("/zcu/api/v1/blocks?count=5")).json();
  assert(zcuBlocks.length === 5 && /^0x[0-9a-f]{64}$/.test(zcuBlocks[0].hash), "zcu: bad blocks.");
  const txpool = await (await checkedRead("/zcu/api/v1/mempool")).json();
  assert(Number.isSafeInteger(txpool.pending), "zcu: invalid txpool feed.");
  const zcuBlock = await (await checkedRead(`/zcu/api/v1/block/${zcuBlocks[0].hash}`)).json();
  assert(zcuBlock.number === zcuBlocks[0].number, "zcu: block lookup mismatch.");
  const status = await (await checkedRead("/zcu/api/v1/indexer-status")).json();
  assert(typeof status.available === "boolean", "zcu: indexer status shape is wrong.");
  if (!status.available) {
    // Without the indexer, history routes must say so rather than answer empty.
    assert(
      (await read("/zcu/api/v1/richlist")).status === 503,
      "zcu: richlist looked healthy without its indexer.",
    );
  }
  assert((await read("/zcu/api/v1/tx/0x1234")).status === 400, "zcu: bad tx hash accepted.");
  const compat = await (await checkedRead("/zcu/api?module=block&action=eth_block_number")).json();
  assert(/^0x[0-9a-f]+$/.test(compat.result), "zcu: Etherscan-style API did not answer.");
  for (const page of ["", "/mempool", "/blocks", "/mining", "/tokens", "/docs", "/about"]) {
    const html = await (await checkedRead(`/zcu${page}`)).text();
    assert(html.includes('data-chain="zcu"'), `zcu${page}: chain theme not applied.`);
  }
  // Retired scan.zerochill.com page shapes land on the matching page.
  const oldScan = await read("/zcu/address/0x0000000000000000000000000000000000000000/tokens");
  assert(
    oldScan.status === 301 &&
      oldScan.headers
        .get("location")
        ?.endsWith("/zcu/address/0x0000000000000000000000000000000000000000"),
    "zcu: legacy scan path did not redirect.",
  );

  // ── Unknown chains and pages are real 404s ──
  assert((await read("/btc")).status === 404, "Unknown chain did not 404.");
  assert((await read("/txc/nope")).status === 404, "Unknown page did not 404.");
  assert((await read("/btc/api/v1/blocks")).status === 404, "Unknown chain API did not 404.");

  // ── Search goes to the chain that holds the record ──
  const iskHit = await read(`/search?q=${utxoBlock.isk.id}`);
  assert(
    iskHit.status >= 300 &&
      iskHit.status < 400 &&
      iskHit.headers.get("location")?.includes(`/isk/block/${utxoBlock.isk.id}`),
    "Search did not route an ISK block hash to ISK.",
  );
  const zcuHit = await read(`/search?q=${zcuBlocks[0].hash}`);
  assert(
    zcuHit.headers.get("location")?.includes(`/zcu/block/${zcuBlocks[0].hash}`),
    "Search did not route a ZCU block hash to ZCU.",
  );
  // A height exists on every chain: the user chooses.
  // A slow chain is reported as unavailable rather than omitted, so allow it
  // a second and third chance before calling the routing wrong.
  let offered = false;
  for (let attempt = 0; attempt < 3 && !offered; attempt++) {
    const choices = await (await checkedRead("/search?q=1000")).text();
    offered = ["/txc/block/", "/isk/block/", "/zcu/block/"].every((p) => choices.includes(p));
  }
  assert(offered, "A shared height did not offer every chain.");

  // ── Legacy single-chain hosts ──
  const legacyTip = await checkedRead("/api/v1/blocks/tip/height", onHost("mempool.texitcoin.org"));
  assert(/^\d+$/.test((await legacyTip.text()).trim()), "Legacy TXC API did not answer in place.");
  const legacyIsk = await checkedRead("/api/blocks/tip/height", onHost("mempool.iskandercoin.com"));
  assert(/^\d+$/.test((await legacyIsk.text()).trim()), "Legacy ISK API did not answer in place.");
  const legacyZcu = await (
    await checkedRead("/api/v1/chain", onHost("mempool.zerochill.com"))
  ).json();
  assert(legacyZcu.chainId === 90031273, "Legacy ZCU API did not answer in place.");
  const legacyScan = await (
    await checkedRead("/api?module=block&action=eth_block_number", onHost("scan.zerochill.com"))
  ).json();
  assert(/^0x/.test(legacyScan.result), "Legacy scan API did not answer in place.");
  const mobile = await read("/v1/default", onHost("price.texitcoin.org"));
  assert(
    mobile.status === 200 || mobile.status === 503,
    "Legacy price endpoint is not routed on price.texitcoin.org.",
  );
  const moved = await read("/tx/abc?x=1", onHost("mempool.iskandercoin.com"));
  assert(
    moved.status === 301 &&
      moved.headers.get("location") === "https://mempool.honest.money/isk/tx/abc?x=1",
    "Legacy page did not redirect to the canonical URL.",
  );
  const docs = await read("/api", onHost("mempool.texitcoin.org"));
  assert(
    docs.headers.get("location") === "https://mempool.honest.money/txc/docs",
    "Legacy /api did not lead to the docs.",
  );

  console.log("Smoke check passed: hub, three chains, search and legacy hosts.");
} finally {
  child.kill();
  await child.exited;
}
