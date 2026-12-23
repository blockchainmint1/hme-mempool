import { CHAINS, isChainId, type ChainMeta } from "./chains";

/** Title, description and the matching Open Graph tags for a page. */
export function pageMeta(title: string, description: string) {
  return [
    { title },
    { name: "description", content: description },
    { property: "og:title", content: title },
    { property: "og:description", content: description },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ];
}

/** Head for a `/$chain/...` page: the text is built from the chain in the URL. */
export function chainHead(
  chainParam: string,
  build: (chain: ChainMeta) => { title: string; description: string },
) {
  const chain = isChainId(chainParam) ? CHAINS[chainParam] : null;
  if (!chain) return { meta: [{ title: "Not found — Honest Money Mempool" }] };
  const { title, description } = build(chain);
  return { meta: pageMeta(title, description) };
}
