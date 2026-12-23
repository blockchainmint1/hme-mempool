# Architecture rules

## Shape

- `src/lib/chains.ts` is the only place a chain is described. A difference
  between TXC and ISK is a field there, never a branch on the chain id in a
  page or handler.
- `src/routes/$chain/*` serves TXC and ISK. `src/routes/zcu/*` serves the EVM
  chain; its static routes take precedence over `$chain`.
- The browser calls only same-origin `/<chain>/api/v1/*`. Backends, nodes and
  indexers are reached from the server (`*.server.ts`), so they can move
  without a client change and credentials never reach a bundle.
- Every query key starts with the chain id, so one chain's cache can never
  answer for another.
- `<html data-chain>` swaps design tokens in `src/styles.css`. Components use
  tokens (`text-primary`, `bg-surface-2`, `--color-fee-*`), not chain colours.

## Data honesty

- Unavailable is never shown as a healthy zero or an empty list. A failed
  refresh keeps the last values and marks them stale; a missing figure is "—".
- Error responses are `no-store`. Only successful reads are cached.
- Search reports "not found" only for chains that answered; a chain that
  could not be asked is listed as unavailable.
- Unknown chains, pages and API routes are real 404s.

## UTXO API (`src/lib/utxo/api.server.ts`)

- Validate identifiers, bound numeric parameters and whitelist the query
  string before anything is forwarded to a backend.
- A backend redirect means "route not implemented" and becomes a 404.
- Routes a chain does not support (token routes without an Omni scanner) are
  refused here; otherwise the backend reads the path as an address.
- Reads may be retried; the transaction broadcast is forwarded exactly once
  with a bounded body.

## ZCU

- Historical analytics read the indexer API and degrade to bounded live-node
  samples, tagged with their actual source and window.
- The node client lives in `rpc.server.ts`, reads its URL and credentials at
  request time, and sends credentials only to an explicitly configured node.
  `ZCU_CHAIN_ID` is the expected network identity; a mismatched node is never
  relabelled.
- The target block time comes only from `ZCU_NETWORK.blockTimeSec`.
- Etherscan-style compatibility (`/zcu/api?module=&action=`) implements only
  actions backed by real data, refuses unsupported actions and filters, bounds
  every list, and never caches failures.
- Gas bands describe sampled demand, not predicted block inclusion.

## Hosting

- The app is a Node server behind nginx on our own box (`deploy/`). Do not add
  platform-specific runtime APIs.
- Legacy hosts: API paths are answered in place, pages redirect permanently
  (`src/lib/legacy-hosts.ts`). Client-disconnected requests are cancellations,
  not errors.
- The site loads no third-party scripts, fonts or trackers; the CSP in
  `src/server.ts` enforces it.

## Checks

`bun run check` must pass: typecheck, lint, unit tests, production build and
the live smoke test. `infra/` stacks are independent packages with their own
tests and are not part of it.
