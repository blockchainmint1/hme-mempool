import { useUtxoChain } from "@/lib/use-chain";
import { utxoApi } from "./esplora";

/** Inside `/$chain/...` pages: the chain being viewed and its API client. */
export function useUtxo() {
  const chain = useUtxoChain();
  return { chain, api: utxoApi(chain.id) };
}
