// The public API reference, built from the chain registry so the docs page
// can never advertise a route a chain does not serve.

import { CANONICAL_ORIGIN, type UtxoChainMeta } from "@/lib/chains";

export interface Endpoint {
  method: "GET" | "POST" | "WS";
  path: string;
  summary: string;
  /** Example response (may be truncated). */
  example?: string;
}

export interface EndpointGroup {
  id: string;
  title: string;
  description: string;
  endpoints: Endpoint[];
}

/** Base URL of a chain's REST API on this site. */
export function apiOrigin(chain: UtxoChainMeta): string {
  return `${CANONICAL_ORIGIN}/${chain.id}`;
}

/** The chain backend's own host, which also serves the WebSocket. */
export function backendHost(chain: UtxoChainMeta): string {
  return new URL(chain.defaultBackend).host;
}

export function restGroups(chain: UtxoChainMeta): EndpointGroup[] {
  const t = chain.ticker;
  const address = chain.examples.address;
  const pool = Object.entries(chain.knownPools)[0];
  const groups: EndpointGroup[] = [
    {
      id: "chain",
      title: "Chain tip & blocks",
      description: "Current chain tip and block summaries.",
      endpoints: [
        {
          method: "GET",
          path: "/api/v1/blocks/tip/height",
          summary: "Latest block height (plain text).",
          example: "312188",
        },
        { method: "GET", path: "/api/v1/blocks/tip/hash", summary: "Hash of the latest block." },
        {
          method: "GET",
          path: "/api/v1/blocks",
          summary: "The 15 most recent blocks, newest first.",
        },
        {
          method: "GET",
          path: "/api/v1/blocks/:startHeight",
          summary: "15 blocks ending at the given height (descending).",
        },
        { method: "GET", path: "/api/v1/block/:hash", summary: "Block details by hash." },
        {
          method: "GET",
          path: "/api/v1/block-height/:height",
          summary: "Block hash for the given height.",
        },
        { method: "GET", path: "/api/v1/block/:hash/txids", summary: "All txids in a block." },
        {
          method: "GET",
          path: "/api/v1/block/:hash/txs",
          summary: "The first 25 transactions of a block; append /:startIndex to page.",
        },
      ],
    },
    {
      id: "tx",
      title: "Transactions",
      description: "Transaction lookup, outspends, raw hex and broadcast.",
      endpoints: [
        {
          method: "GET",
          path: "/api/v1/tx/:txid",
          summary: "Full transaction object (inputs, outputs, fee, status).",
        },
        { method: "GET", path: "/api/v1/tx/:txid/status", summary: "Confirmation status." },
        { method: "GET", path: "/api/v1/tx/:txid/hex", summary: "Raw transaction hex." },
        {
          method: "GET",
          path: "/api/v1/tx/:txid/outspends",
          summary: "Array of {spent, txid?, vin?} per output.",
        },
        {
          method: "POST",
          path: "/api/v1/tx",
          summary:
            "Broadcast a signed transaction. Body: the raw transaction hex as text/plain. Returns the txid.",
        },
      ],
    },
    {
      id: "address",
      title: "Addresses",
      description: "Balance, UTXOs, transaction history.",
      endpoints: [
        {
          method: "GET",
          path: "/api/v1/address/:addr",
          summary: "Address summary: chain_stats + mempool_stats.",
        },
        {
          method: "GET",
          path: "/api/v1/address/:addr/utxo",
          summary: "Unspent outputs at this address.",
        },
        {
          method: "GET",
          path: "/api/v1/address/:addr/txs",
          summary: "Most recent transactions involving this address.",
        },
        {
          method: "GET",
          path: "/api/v1/address/:addr/balance-history?bucket=day&limit=400",
          summary:
            "Balance time series for the address, computed from every credit and debit in the indexer. `bucket` is `day` (default) or `hour`. Balances in satoshis. Cached 30s.",
          example: BALANCE_EXAMPLE.replace("TjfL5...", `${address.slice(0, 5)}...`),
        },
        {
          method: "GET",
          path: "/api/v1/richlist?limit=100",
          summary:
            "Top N addresses by confirmed unspent balance (max 500). Balances in satoshis. Cached 60s.",
          example: RICHLIST_EXAMPLE.replace("txc1q...", `${chain.bech32Hrp}1q...`),
        },
      ],
    },
    {
      id: "mempool",
      title: "Mempool & fees",
      description: "Live mempool snapshot and fee estimates.",
      endpoints: [
        {
          method: "GET",
          path: "/api/v1/mempool",
          summary: "Mempool size, vsize, fee histogram.",
          example: `{\n  "count": 24,\n  "vsize": 5821,\n  "total_fee": 5821,\n  "fee_histogram": [[1,5821]]\n}`,
        },
        {
          method: "GET",
          path: "/api/v1/mempool/recent",
          summary: "Most recent unconfirmed transactions.",
        },
        {
          method: "GET",
          path: "/api/v1/mempool/txids",
          summary: "Every txid currently in the mempool.",
        },
        {
          method: "GET",
          path: "/api/v1/fees/recommended",
          summary: "Fastest / 30-min / 1-hour / economy / minimum fee rates in sat/vB.",
          example: `{\n  "fastestFee": 1,\n  "halfHourFee": 1,\n  "hourFee": 1,\n  "economyFee": 1,\n  "minimumFee": 1\n}`,
        },
        {
          method: "GET",
          path: "/api/v1/fees/mempool-blocks",
          summary: "Projected next blocks by fee bucket.",
        },
        {
          method: "GET",
          path: "/api/v1/fee-estimates",
          summary: "Esplora-style fee estimates keyed by confirmation target.",
        },
      ],
    },
    {
      id: "mining",
      title: "Mining",
      description: "Hashrate, difficulty, block times and pool share.",
      endpoints: [
        {
          method: "GET",
          path: "/api/v1/mining/hashrate?window=1w",
          summary: chain.poolHashrate
            ? 'Network hashrate and difficulty time series. window = 1d | 1w | 1m | 3m | 1y. `currentHashrate` is read live from the Honest Money pool; if the pool is unreachable it falls back to the chain-derived estimate and `source` becomes "chain". `computedHashrate` is always the chain-derived value. History is always chain-derived.'
            : 'Network hashrate and difficulty time series, computed from block headers. window = 1d | 1w | 1m | 3m | 1y. `source` is "chain".',
          example: HASHRATE_EXAMPLE,
        },
        {
          method: "GET",
          path: "/api/v1/block-times?window=7d",
          summary:
            "Average, fastest and slowest block intervals over 1d | 7d | 30d, with a time series. Add mode=blocks for one point per recent block.",
        },
        {
          method: "GET",
          path: "/api/v1/difficulty-adjustment",
          summary: `Progress and ETA to the next retarget (every ${chain.retargetBlocks.toLocaleString("en-US")} blocks).`,
        },
        {
          method: "GET",
          path: "/api/v1/mining/pools/1w",
          summary:
            "Pool block share over a window (24h | 1w | 1m), computed by attributing each sampled block to the coinbase payout address that received its reward. `blockCount` is the number of blocks actually inspected; `windowBlockCount` is the estimated total in the window. Cached 10 min.",
          example: POOLS_EXAMPLE.replace(
            "TjfL5Kq58h8VaJMWRkHi2T5wxA5eV6HVwB",
            pool?.[0] ?? address,
          ),
        },
        {
          method: "GET",
          path: "/api/v1/mining/reward-stats/100",
          summary: "Total reward, fees and transactions over the last N blocks.",
        },
      ],
    },
    {
      id: "extras",
      title: `${t} extras`,
      description: `${chain.name}-specific additions on top of the mempool API.`,
      endpoints: [
        {
          method: "GET",
          path: "/api/v1/price",
          summary: `Live ${t} price from ${chain.priceSource === "bitmart" ? "BitMart" : "CoinMarketCap"} (cached 60s). Answers 503 when no quote is available.`,
          example: `{\n  "usd": 0.0961,\n  "change24h": 2.34,\n  "marketCap": ${chain.priceSource === "bitmart" ? 0 : 1200000},\n  "volume24h": 9421,\n  "updatedAt": "2026-06-14T10:30:00Z",\n  "source": "${chain.priceSource}"\n}`,
        },
        {
          method: "GET",
          path: "/api/v1/prices",
          summary: "The same price in mempool.space's shape. USD is -1 when no quote is available.",
          example: `{\n  "time": 1784947421,\n  "USD": 0.0961\n}`,
        },
        {
          method: "GET",
          path: "/api/v1/supply",
          summary: "Circulating supply: the sum of every unspent output tracked by the indexer.",
          example: `{\n  "height": 312188,\n  "circulating": 1331264243.19,\n  "circulating_sats": 133126424319495000,\n  "address_count": 48211,\n  "utxo_count": 910332,\n  "source": "indexer:utxo-set"\n}`,
        },
        {
          method: "GET",
          path: "/api/v1/omni/tx/:txid",
          summary: "Decoded Omni Layer payload, if the transaction carries an Omni OP_RETURN.",
        },
      ],
    },
  ];

  if (chain.omniTokens) {
    groups.splice(3, 0, {
      id: "tokens",
      title: "Omni Layer tokens",
      description: "Token balances and history from the indexer's Omni scanner.",
      endpoints: [
        {
          method: "GET",
          path: "/api/v1/address/:addr/tokens",
          summary: "Token balances held by this address (property id, name, balance).",
        },
        {
          method: "GET",
          path: "/api/v1/address/:addr/token-txs",
          summary: "Recent token transactions touching this address, with valid/invalid status.",
        },
        {
          method: "GET",
          path: "/api/v1/address/_tokens",
          summary: "All known tokens (properties) with holder counts.",
        },
        {
          method: "GET",
          path: "/api/v1/address/_token/:id?limit=100",
          summary: "One token's details plus its top holders.",
        },
        {
          method: "GET",
          path: "/api/v1/address/_omni/status",
          summary: "Token scanner progress (scanned height vs indexed tip).",
        },
      ],
    });
  }
  return groups;
}

export function wsGroups(chain: UtxoChainMeta): EndpointGroup[] {
  const host = backendHost(chain);
  return [
    {
      id: "ws-connect",
      title: "Connecting",
      description: `The chain backend serves a mempool.space-style WebSocket on its own host, ${host}. This site's pages read the REST API, which is the reference for current state.`,
      endpoints: [
        { method: "WS", path: `wss://${host}/api/v1/ws`, summary: "Open a WebSocket connection." },
      ],
    },
    {
      id: "ws-subscribe",
      title: "Subscriptions",
      description: "Send a JSON message to subscribe to live updates.",
      endpoints: [
        {
          method: "WS",
          path: `{"action":"want","data":["blocks","mempool-blocks","stats"]}`,
          summary: "Subscribe to new blocks, projected mempool blocks, and global stats.",
        },
        {
          method: "WS",
          path: `{"track-address":"${chain.examples.address}"}`,
          summary: "Subscribe to all transactions involving an address.",
        },
        {
          method: "WS",
          path: `{"track-tx":"<txid>"}`,
          summary: "Subscribe to confirmation status updates for a single tx.",
        },
      ],
    },
  ];
}

const BALANCE_EXAMPLE = `{\n  "address": "TjfL5...",\n  "bucket": "day",\n  "currentBalance": 133126424319495,\n  "indexedTip": 312529,\n  "points": 142,\n  "history": [\n    { "t": 1768435200, "balance": 100000000000, "delta": 100000000000 },\n    { "t": 1768521600, "balance": 102500000000, "delta": 2500000000 }\n  ]\n}`;
const RICHLIST_EXAMPLE = `{\n  "computed_at": 1781494149,\n  "indexed_tip": 312529,\n  "limit": 5,\n  "total_entries": 5,\n  "entries": [\n    { "address": "txc1q...", "balance": 300765299989780, "utxo_count": 1 }\n  ]\n}`;
const POOLS_EXAMPLE = `{\n  "window": "1w",\n  "pools": [\n    {\n      "poolId": 1,\n      "name": "honest.money",\n      "slug": "honest-money",\n      "link": "https://pool.honest.money",\n      "address": "TjfL5Kq58h8VaJMWRkHi2T5wxA5eV6HVwB",\n      "blockCount": 36,\n      "rank": 1,\n      "emptyBlocks": 26\n    }\n  ],\n  "blockCount": 36,\n  "windowBlockCount": 3360,\n  "sampled": true,\n  "lastEstimatedHashrate": 15517223062374.5,\n  "tipHeight": 332595\n}`;
const HASHRATE_EXAMPLE = `{\n  "window": "1w",\n  "tipHeight": 332173,\n  "computedAt": 1782205885,\n  "currentHashrate": 18916792441409.37,\n  "currentDifficulty": 770771.568,\n  "source": "pool",\n  "computedHashrate": 20563960911777.14,\n  "poolWorkers": 0,\n  "blocks24h": 438,\n  "blockReward": 254,\n  "hashrates": [\n    { "timestamp": 1781601085, "avgHashrate": 18910223104.1 }\n  ],\n  "difficulty": [\n    { "timestamp": 1781601085, "difficulty": 268914.7, "height": 313035 }\n  ],\n  "formula": "hashrate = difficulty * 2^32 / avg_block_time_sec",\n  "sampleSizePerPoint": 15\n}`;
