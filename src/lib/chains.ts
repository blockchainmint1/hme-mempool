// The single registry of chains this mempool serves. Everything that differs
// between chains (names, upstream hosts, links, capabilities) lives here so
// pages, API handlers, search and docs never drift apart. Client-safe: no
// secrets, and no environment reads (see lib/utxo/backend.server.ts for the
// server-side upstream overrides).

export type ChainId = "txc" | "isk" | "zcu";
export type UtxoChainId = "txc" | "isk";
export type ChainFamily = "utxo" | "evm";

export interface ChainLink {
  label: string;
  url: string;
}

export interface ChainMeta {
  id: ChainId;
  family: ChainFamily;
  /** Full network name, e.g. "TEXITcoin". */
  name: string;
  ticker: string;
  /** One line shown under the name on the hub and in footers. */
  tagline: string;
  /** Short technical descriptor for badges. */
  descriptor: string;
  /** Project home page. */
  site: ChainLink;
  /** Extra outbound links shown in the footer. */
  links: ChainLink[];
  /** Hostnames of the old single-chain mempools that now point here. */
  legacyHosts: string[];
  /** Target seconds per block. */
  blockTimeSec: number;
  /** Sections available under /<chain>/<section>, in nav order. "" is the dashboard. */
  nav: { section: string; label: string }[];
  /** Matching page on explorer.honest.money. */
  explorer: string;
}

export interface KnownPool {
  name: string;
  slug: string;
  link: string;
}

export interface UtxoChainMeta extends ChainMeta {
  id: UtxoChainId;
  family: "utxo";
  /** Default public backend (mempool API + address indexer), no trailing slash. */
  defaultBackend: string;
  /** Base58 version bytes and derivation facts shown on the About page. */
  pubKeyHash: number;
  scriptHash: number;
  addressPrefix: string;
  bech32Hrp: string;
  coinType: number | null;
  /** Address shapes that unambiguously belong to this chain. */
  addressPatterns: RegExp[];
  /** Blocks between difficulty retargets. */
  retargetBlocks: number;
  /**
   * How /v1/difficulty-adjustment is answered: "backend" forwards the mempool
   * backend's own figure, "headers" computes it here from block headers
   * because the backend assumes Bitcoin's 2016-block window.
   */
  retargetSource: "backend" | "headers";
  /** Same choice for /v1/fees/recommended ("estimates" derives it from /fee-estimates). */
  feeSource: "backend" | "estimates";
  /** The address indexer also tracks Omni Layer token balances. */
  omniTokens: boolean;
  /** Headline hashrate comes from the pool first, then block headers. */
  poolHashrate: boolean;
  /** Where the USD price comes from. */
  priceSource: "coinmarketcap" | "bitmart";
  /** BitMart spot pair, when priceSource is "bitmart". */
  bitmartSymbol?: string;
  /** Coinbase payout addresses of known pools. */
  knownPools: Record<string, KnownPool>;
  /** Whether the chain has its own manifesto page. */
  manifesto: boolean;
  /** Short flavour line for the dashboard's last stat tile. */
  origin: { label: string; value: string; hint: string };
  /** Real on-chain values so docs examples open a working page. */
  examples: { block: string; tx: string; address: string };
}

export interface EvmChainMeta extends ChainMeta {
  id: "zcu";
  family: "evm";
  chainId: number;
}

const BASE58 = "[1-9A-HJ-NP-Za-km-z]";

const UTXO_NAV = [
  { section: "", label: "Dashboard" },
  { section: "mempool", label: "Mempool" },
  { section: "blocks", label: "Blocks" },
  { section: "mining", label: "Mining" },
  { section: "graphs", label: "Graphs" },
  { section: "richlist", label: "Richlist" },
  { section: "docs", label: "API" },
  { section: "about", label: "About" },
];

export const TXC: UtxoChainMeta = {
  id: "txc",
  family: "utxo",
  name: "TEXITcoin",
  ticker: "TXC",
  tagline: "Honest money, mined in Texas.",
  descriptor: "Layer 1 · Scrypt proof of work · Omni Layer",
  site: { label: "texitcoin.org", url: "https://texitcoin.org" },
  links: [
    { label: "Build on TXC", url: "https://texitcoin.org/build" },
    { label: "Token explorer", url: "https://tokens.texitcoin.org" },
    { label: "Honest Money Pool", url: "https://pool.honest.money" },
  ],
  legacyHosts: ["mempool.texitcoin.org", "price.texitcoin.org"],
  blockTimeSec: 180,
  nav: UTXO_NAV,
  explorer: "https://explorer.honest.money/txc",
  defaultBackend: "https://api.mempool.texitcoin.org/api",
  pubKeyHash: 0x42,
  scriptHash: 0x32,
  addressPrefix: "T",
  bech32Hrp: "txc",
  coinType: null,
  addressPatterns: [new RegExp(`^T${BASE58}{25,40}$`), /^txc1[02-9ac-hj-np-z]{11,87}$/i],
  retargetBlocks: 2016,
  retargetSource: "backend",
  feeSource: "backend",
  omniTokens: true,
  poolHashrate: true,
  priceSource: "coinmarketcap",
  knownPools: {
    TjfL5Kq58h8VaJMWRkHi2T5wxA5eV6HVwB: {
      name: "honest.money",
      slug: "honest-money",
      link: "https://pool.honest.money",
    },
  },
  manifesto: false,
  origin: { label: "Mined in", value: "Texas", hint: "by individuals · 3-min blocks" },
  examples: {
    block: "8232ffe23efaa768d06468c9ee23443c6bb97d999c6ef854033af4dbe22b203d",
    tx: "94c18508dee8aafa3666bab778f276e84ea9542945f91de68c39eeceb636f4e8",
    address: "TcL9W7pfcMsJ8D9NHotmFTjG5QRDVtmXtF",
  },
};

export const ISK: UtxoChainMeta = {
  id: "isk",
  family: "utxo",
  name: "Iskander Coin",
  ticker: "ISK",
  tagline: "Honest money, mined by individuals.",
  descriptor: "Sister chain · Scrypt proof of work · Omni Layer",
  site: { label: "iskandercoin.com", url: "https://iskandercoin.com" },
  links: [
    { label: "Build on ISK", url: "https://iskandercoin.com/build" },
    { label: "Honest Money Pool", url: "https://pool.honest.money" },
  ],
  legacyHosts: ["mempool.iskandercoin.com"],
  blockTimeSec: 180,
  nav: [...UTXO_NAV.slice(0, -1), { section: "manifesto", label: "Manifesto" }, UTXO_NAV.at(-1)!],
  explorer: "https://explorer.honest.money/isk",
  defaultBackend: "https://api.mempool.iskandercoin.com/api",
  pubKeyHash: 0x2d,
  scriptHash: 0x2c,
  addressPrefix: "K",
  bech32Hrp: "isk",
  coinType: 969696,
  addressPatterns: [new RegExp(`^K${BASE58}{25,40}$`), /^isk1[02-9ac-hj-np-z]{11,87}$/i],
  retargetBlocks: 480,
  retargetSource: "headers",
  feeSource: "estimates",
  omniTokens: false,
  poolHashrate: false,
  priceSource: "bitmart",
  bitmartSymbol: "ISK$_USDT",
  knownPools: {
    KLkngxf93xCb89k963NrwwRMDuvxvxCP1D: {
      name: "honest.money",
      slug: "honest-money",
      link: "https://pool.honest.money",
    },
  },
  manifesto: true,
  origin: { label: "Chain", value: "Iskander", hint: "Omni Layer 2 · 3-min blocks" },
  examples: {
    block: "a9be6cd932fb1d4340a5bdde281c5d5b886beb271fd51fa0db0b75a9be2d19dc",
    tx: "4a847b9d970bb2a2042e4ba791ba2527f9f2fb9b8b5c10de45e5cc6957d610f3",
    address: "KSLLgEJoQwyPedMKQYHmFVhoE1Q4NZWfuq",
  },
};

export const ZCU: EvmChainMeta = {
  id: "zcu",
  family: "evm",
  name: "Zero Chill Units",
  ticker: "ZCU",
  tagline: "Proof of Play, settled on chain.",
  descriptor: "EVM · Scrypt merged-mined proof of work",
  site: { label: "zerochill.com", url: "https://zerochill.com" },
  links: [
    { label: "Build on ZCU", url: "https://zerochill.com/build" },
    { label: "Node source", url: "https://github.com/blockchainmint1/zcu-geth" },
  ],
  legacyHosts: ["mempool.zerochill.com", "scan.zerochill.com"],
  blockTimeSec: 180,
  nav: [
    { section: "", label: "Dashboard" },
    { section: "mempool", label: "Txpool" },
    { section: "blocks", label: "Blocks" },
    { section: "mining", label: "Mining" },
    { section: "richlist", label: "Richlist" },
    { section: "tokens", label: "Tokens" },
    { section: "graphs", label: "Graphs" },
    { section: "docs", label: "API" },
    { section: "about", label: "About" },
  ],
  explorer: "https://explorer.honest.money/zcu",
  chainId: 90031273,
};

export const CHAINS: Record<ChainId, ChainMeta> = { txc: TXC, isk: ISK, zcu: ZCU };
export const UTXO_CHAINS: Record<UtxoChainId, UtxoChainMeta> = { txc: TXC, isk: ISK };
export const CHAIN_IDS: ChainId[] = ["txc", "isk", "zcu"];
export const UTXO_CHAIN_IDS: UtxoChainId[] = ["txc", "isk"];

/** The public URL this app is served from. Legacy hosts redirect pages here. */
export const CANONICAL_ORIGIN = "https://mempool.honest.money";

export function isChainId(value: unknown): value is ChainId {
  return typeof value === "string" && (CHAIN_IDS as string[]).includes(value);
}

export function isUtxoChainId(value: unknown): value is UtxoChainId {
  return value === "txc" || value === "isk";
}

/** The chain a URL path belongs to ("/txc/block/…" → "txc"), or null. */
export function chainFromPath(pathname: string): ChainId | null {
  const first = pathname.split("/")[1]?.toLowerCase();
  return isChainId(first) ? first : null;
}

/**
 * The section of a chain page ("/txc/richlist" → "richlist", "/txc" → "").
 * Used by the chain switcher to keep the visitor on the same kind of page.
 */
export function sectionFromPath(pathname: string): string {
  const parts = pathname.split("/").filter(Boolean);
  return isChainId(parts[0]?.toLowerCase()) ? (parts[1] ?? "") : "";
}

/** Path of a chain section, e.g. chainPath("isk", "blocks") → "/isk/blocks". */
export function chainPath(chain: ChainId, section = ""): string {
  return section ? `/${chain}/${section}` : `/${chain}`;
}
