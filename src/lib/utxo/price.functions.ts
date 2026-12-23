import { createServerFn } from "@tanstack/react-start";
import { UTXO_CHAINS, isUtxoChainId } from "@/lib/chains";
import { getPrice, type CoinPrice } from "./price.server";

export type { CoinPrice };

/** USD price for a UTXO chain, or null when no quote is available. */
export const getChainPrice = createServerFn({ method: "GET" })
  .inputValidator((input: { chain: string }) => ({ chain: String(input?.chain ?? "") }))
  .handler(async ({ data }): Promise<CoinPrice | null> => {
    if (!isUtxoChainId(data.chain)) return null;
    return getPrice(UTXO_CHAINS[data.chain]);
  });
