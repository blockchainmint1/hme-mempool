import { Link } from "@tanstack/react-router";
import type { ChainId } from "@/lib/chains";

type Kind = "block" | "tx" | "address";

/** Typed link to a block, transaction or address on any chain. */
export function RecordLink({
  chain,
  kind,
  id,
  className,
  children,
}: {
  chain: ChainId;
  kind: Kind;
  id: string;
  className?: string;
  children: React.ReactNode;
}) {
  if (chain === "zcu") {
    return kind === "block" ? (
      <Link to="/zcu/block/$hash" params={{ hash: id }} className={className}>
        {children}
      </Link>
    ) : kind === "tx" ? (
      <Link to="/zcu/tx/$txid" params={{ txid: id }} className={className}>
        {children}
      </Link>
    ) : (
      <Link to="/zcu/address/$addr" params={{ addr: id }} className={className}>
        {children}
      </Link>
    );
  }
  return kind === "block" ? (
    <Link to="/$chain/block/$hash" params={{ chain, hash: id }} className={className}>
      {children}
    </Link>
  ) : kind === "tx" ? (
    <Link to="/$chain/tx/$txid" params={{ chain, txid: id }} className={className}>
      {children}
    </Link>
  ) : (
    <Link to="/$chain/address/$addr" params={{ chain, addr: id }} className={className}>
      {children}
    </Link>
  );
}
