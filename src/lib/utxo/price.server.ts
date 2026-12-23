// USD price per chain. Market quotes are the one deliberate exception to
// "all data comes from our own infrastructure": TXC uses CoinMarketCap (needs
// CMC_API_KEY), ISK uses BitMart's public ticker. Cached for a minute, with
// the last good quote served if the provider blips. No key or no answer
// means null: a price is never invented.

import { cached } from "@/lib/cache.server";
import type { UtxoChainMeta } from "@/lib/chains";

export interface CoinPrice {
  usd: number;
  btc: number;
  change24h: number;
  /** 0 when the provider does not publish one (see /v1/supply). */
  marketCap: number;
  volume24h: number;
  updatedAt: string;
  source: string;
}

async function fromCoinMarketCap(chain: UtxoChainMeta, apiKey: string): Promise<CoinPrice> {
  const url = `https://pro-api.coinmarketcap.com/v2/cryptocurrency/quotes/latest?symbol=${chain.ticker}&convert=USD`;
  const res = await fetch(url, {
    headers: { "X-CMC_PRO_API_KEY": apiKey, Accept: "application/json" },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`CoinMarketCap ${res.status}`);
  const json = (await res.json()) as {
    data?: Record<
      string,
      Array<{
        name: string;
        slug?: string;
        quote: {
          USD: {
            price: number;
            percent_change_24h: number;
            market_cap: number;
            volume_24h: number;
            last_updated: string;
          };
        };
      }>
    >;
  };
  const entries = json.data?.[chain.ticker];
  // Several coins can share a ticker; pick this chain by name.
  const wanted = chain.name.toLowerCase().replace(/\s+/g, "");
  const entry =
    entries?.find(
      (e) => e.name.toLowerCase().replace(/\s+/g, "") === wanted || e.slug === wanted,
    ) ?? entries?.[0];
  if (!entry) throw new Error(`${chain.ticker} not found in CoinMarketCap response`);
  const q = entry.quote.USD;
  return {
    usd: q.price,
    btc: 0,
    change24h: q.percent_change_24h,
    marketCap: q.market_cap,
    volume24h: q.volume_24h,
    updatedAt: q.last_updated,
    source: "coinmarketcap",
  };
}

interface BitmartTicker {
  last: string;
  /** Fractional change over 24h, e.g. "-0.14077". */
  fluctuation: string;
  /** Quote (USDT) volume. */
  qv_24h: string;
  ts: string;
}

async function fromBitmart(symbol: string): Promise<CoinPrice> {
  const url = `https://api-cloud.bitmart.com/spot/quotation/v3/ticker?symbol=${encodeURIComponent(symbol)}`;
  const res = await fetch(url, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`BitMart ${res.status}`);
  const json = (await res.json()) as { data?: BitmartTicker };
  const d = json.data;
  const usd = Number(d?.last);
  if (!d || !Number.isFinite(usd) || usd <= 0) {
    throw new Error(`BitMart returned no ticker for ${symbol}`);
  }
  const fluctuation = Number(d.fluctuation);
  return {
    usd,
    btc: 0,
    change24h: Number.isFinite(fluctuation) ? fluctuation * 100 : 0,
    marketCap: 0,
    volume24h: Number(d.qv_24h) || 0,
    updatedAt: new Date(Number(d.ts) || Date.now()).toISOString(),
    source: "bitmart",
  };
}

export async function getPrice(chain: UtxoChainMeta): Promise<CoinPrice | null> {
  let load: (() => Promise<CoinPrice>) | null = null;
  if (chain.priceSource === "bitmart" && chain.bitmartSymbol) {
    const symbol = chain.bitmartSymbol;
    load = () => fromBitmart(symbol);
  } else if (chain.priceSource === "coinmarketcap") {
    // CMC_API is the name the explorer uses; accept either so one env file serves both.
    const key = process.env.CMC_API_KEY || process.env.CMC_API;
    if (key) load = () => fromCoinMarketCap(chain, key);
  }
  if (!load) return null;
  try {
    return await cached(`price:${chain.id}`, 60_000, load);
  } catch (e) {
    console.error(`[${chain.id}] price lookup failed`, e);
    return null;
  }
}
