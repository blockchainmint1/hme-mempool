import { TrendingDown, TrendingUp } from "lucide-react";
import { useUtxoChain } from "@/lib/use-chain";
import { usePrice } from "@/lib/utxo/use-price";

export function PriceTicker() {
  const chain = useUtxoChain();
  const q = usePrice();
  const p = q.data;
  if (!p) return null;
  const up = p.change24h >= 0;
  return (
    <div className="hidden xl:flex items-center gap-2 px-2.5 py-1 rounded-sm bg-surface-2 border border-border text-xs">
      <span className="text-muted-foreground font-mono">{chain.ticker}</span>
      <span className="font-mono font-semibold">
        ${p.usd.toLocaleString(undefined, { minimumFractionDigits: 4, maximumFractionDigits: 6 })}
      </span>
      <span
        className={`inline-flex items-center gap-0.5 font-mono ${up ? "text-success" : "text-primary"}`}
      >
        {up ? <TrendingUp className="size-3" /> : <TrendingDown className="size-3" />}
        {up ? "+" : ""}
        {p.change24h.toFixed(2)}%
      </span>
    </div>
  );
}
