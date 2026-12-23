# Honest Money Mempool

One mempool site for the three honest.money chains, served from
`https://mempool.honest.money`.

| Path   | Chain                  | Style         | Reads from                                |
| ------ | ---------------------- | ------------- | ----------------------------------------- |
| `/txc` | TEXITcoin (TXC)        | Bitcoin-style | TXC mempool backend + address indexer     |
| `/isk` | Iskander Coin (ISK)    | Bitcoin-style | ISK mempool backend + address indexer     |
| `/zcu` | Zero Chill Units (ZCU) | EVM           | ZCU node (JSON-RPC) + ZCU history indexer |

`/` is the hub: one search box, a live card per chain (pending transactions,
next-block fee or gas price, height, last block) and a merged feed of the
latest blocks across all three.

It replaces the three separate apps `txc-mempool`, `isk-mempool` and
`zcu-mempool`. Everything they served is here, under the chain's prefix.

## What each chain has

| Section                        | TXC           | ISK     | ZCU                   |
| ------------------------------ | ------------- | ------- | --------------------- |
| Dashboard, blocks, tx, address | ✓             | ✓       | ✓                     |
| Mempool / projected blocks     | ✓             | ✓       | ✓ (txpool, gas bands) |
| Mining, hashrate, block times  | ✓             | ✓       | ✓                     |
| Graphs, richlist, API docs     | ✓             | ✓       | ✓                     |
| Omni Layer decoding            | ✓             | ✓       | —                     |
| Omni token balances            | ✓             | —       | —                     |
| ERC-20 tokens, contract verify | —             | —       | ✓                     |
| USD price                      | CoinMarketCap | BitMart | —                     |
| Manifesto page                 | —             | ✓       | ✓                     |

TXC and ISK share one set of pages and one API router. What differs between
them (backend, address formats, retarget interval, fee source, price source,
pool addresses, token support) is data in `src/lib/chains.ts`, not code.

## One search for every chain

Paste a block height, block hash, transaction id or address anywhere.

- `0x…` identifiers are ZCU. `T…`/`txc1…` addresses are TXC. `K…`/`isk1…`
  addresses are ISK. These open directly.
- A bare 64-character hash is checked on all three chains at once.
- A block height exists on every chain. Searching inside a chain opens that
  chain's block; searching from the hub offers all three.
- If a chain cannot be reached, the result says so. "Not found" is only
  reported for chains that actually answered.

## APIs

The browser only ever talks to this origin. Every chain's public API lives
under its prefix, CORS-open, no key:

| Path                             | What                                                         |
| -------------------------------- | ------------------------------------------------------------ |
| `/txc/api/v1/*`, `/isk/api/v1/*` | mempool.space / Esplora-style REST (also without `/v1`)      |
| `POST /<txc\|isk>/api/v1/tx`     | Broadcast a raw transaction                                  |
| `/zcu/api/v1/*`                  | ZCU REST API (chain, blocks, tx, address, tokens, mining, …) |
| `/zcu/api?module=…&action=…`     | Etherscan-style API kept from the retired scan.zerochill.com |
| `/<chain>/docs`                  | The reference for that chain                                 |

On TXC and ISK most routes pass through to the chain backend after input
validation. These are computed here: `mining/hashrate`, `block-times`,
`mining/pools/:window`, `supply`, `richlist`, `price`, `prices`,
`omni/tx/:txid`, and on ISK also `difficulty-adjustment` and
`fees/recommended`.

## Legacy domains

When the old domains are pointed at this app:

| Host                                           | Chain |
| ---------------------------------------------- | ----- |
| `mempool.texitcoin.org`, `price.texitcoin.org` | TXC   |
| `mempool.iskandercoin.com`                     | ISK   |
| `mempool.zerochill.com`, `scan.zerochill.com`  | ZCU   |

- **API paths keep working in place**, with no redirect:
  `mempool.texitcoin.org/api/v1/blocks` is answered as `/txc/api/v1/blocks`,
  `scan.zerochill.com/api?module=…` as `/zcu/api?module=…`, and
  `price.texitcoin.org/v1/default` (the mobile app's price call) as
  `/txc/v1/default`. Transaction broadcast (`POST`) is included.
- **Pages redirect permanently** to the canonical URL, keeping path and query:
  `mempool.iskandercoin.com/tx/<id>` → `mempool.honest.money/isk/tx/<id>`.
  Old scan.zerochill.com page shapes are mapped to the matching page.

**Do not point `api.mempool.texitcoin.org` or `api.mempool.iskandercoin.com`
here.** Those are the chain backends this app reads from.

The rules live in `src/lib/legacy-hosts.ts` and are covered by tests.

## Configuration

The app runs with no configuration: TXC and ISK default to their public
backends and ZCU to the public node. On the box, point it at the local
services instead. Anything not configured shows "unavailable"; it never shows
zero.

| Environment variable                                                   | Used for                                                       |
| ---------------------------------------------------------------------- | -------------------------------------------------------------- |
| `TXC_API_URL`, `ISK_API_URL`                                           | Mempool backend base URL (ends in `/api`)                      |
| `TXC_INDEXER_URL`, `ISK_INDEXER_URL`                                   | Address indexer, if served separately                          |
| `CMC_API_KEY`                                                          | CoinMarketCap key for the TXC price                            |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_NOTIFY_SECRET`, `TELEGRAM_NOTIFY_CHAT` | Alert relay used by the TXC stack scripts                      |
| `ZCU_RPC_URL`, `ZCU_RPC_USER`, `ZCU_RPC_PASS`, `ZCU_RPC_TIMEOUT_MS`    | ZCU node JSON-RPC                                              |
| `ZCU_CHAIN_ID`                                                         | Expected chain id (default `90031273`)                         |
| `ZCU_INDEXER_URL`, `ZCU_INDEXER_TOKEN`                                 | ZCU history indexer: richlist, tokens, contracts, verification |
| `PORT`, `HOST`                                                         | Listen address                                                 |

`.env.example` lists them all. Secrets belong in `/etc/hme-mempool.env` on the
server, never in the repository.

## Develop

```bash
bun install
```

```bash
bun run dev
```

```bash
bun run check
```

`check` runs typecheck, lint, unit tests, a production build, and a smoke test
that boots the production server and verifies live reads, search routing and
legacy hosts on every chain. The steps are also available individually:
`typecheck`, `lint`, `test`, `build`, `smoke`.

## Deploy

The app builds to a plain Node server (Node 20 or newer). Bun is only needed to
install and build.

```bash
bun install --frozen-lockfile
```

```bash
bun run build
```

```bash
PORT=3001 node .output/server/index.mjs
```

`.output/` is self-contained: it can be built elsewhere and copied to the box
on its own.

`deploy/` has what the server needs around it:

- `hme-mempool.service`: a systemd unit that runs the server on
  `127.0.0.1:3001` and reads configuration from `/etc/hme-mempool.env`.
- `nginx.conf`: a site for `mempool.honest.money` and the legacy hostnames,
  proxying to that port. It passes the original `Host` header through, which
  is how the app tells a legacy domain from the canonical one.

To move a legacy domain over, point its DNS at the box and make sure its name
is in the nginx `server_name` list with a certificate. Nothing in the app
needs to change.

## Backend stacks

`infra/` carries the server-side stacks the old repositories held, unchanged:

- `infra/txc-stack`: TXC node, address indexer (with the Omni scanner),
  Electrum shim, nginx and maintenance scripts.
- `infra/isk-stack`: the same for ISK.
- `infra/zcu-indexer`: ZCU history indexer, its API, Postgres and the contract
  verification workers.
- `infra/zcu-archive`: the ZCU archive node used for balance-history replay.

They are deployed separately from this app and have their own READMEs.

Not carried over: ISK's `/api/public/isk-install` endpoint, which served a
tarball of the ISK stack embedded in the app. The stack is in
`infra/isk-stack` instead.
