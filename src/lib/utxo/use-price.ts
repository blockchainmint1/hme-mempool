import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useUtxoChain } from "@/lib/use-chain";
import { getChainPrice, type CoinPrice } from "./price.functions";

/** Shared USD price query for the chain being viewed: one in-flight request across the page. */
export function usePrice() {
  const chain = useUtxoChain();
  const fn = useServerFn(getChainPrice);
  return useQuery<CoinPrice | null>({
    queryKey: [chain.id, "price"],
    queryFn: () => fn({ data: { chain: chain.id } }),
    refetchInterval: 60_000,
    staleTime: 60_000,
  });
}
