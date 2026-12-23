import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { UTXO_CHAINS, isUtxoChainId } from "@/lib/chains";
import { chainHead } from "@/lib/head";
import { useUtxo } from "@/lib/utxo/use-utxo";

// Only chains with their own manifesto (chains.ts) have this page.
export const Route = createFileRoute("/$chain/manifesto")({
  beforeLoad: ({ params }) => {
    if (!isUtxoChainId(params.chain) || !UTXO_CHAINS[params.chain].manifesto) throw notFound();
  },
  head: ({ params }) =>
    chainHead(params.chain, (c) => ({
      title: `Manifesto — ${c.name} (${c.ticker})`,
      description: `Why ${c.name} exists: honest money, open infrastructure, and verifiable data for everyone.`,
    })),
  component: ManifestoPage,
});

function ManifestoPage() {
  const { chain } = useUtxo();
  return (
    <div className="max-w-3xl mx-auto px-4 py-10">
      <h1 className="font-display text-4xl mb-6">Manifesto</h1>
      <div className="space-y-4 text-muted-foreground leading-relaxed">
        <p>
          Money should be honest. It should be countable, verifiable, and impossible to quietly
          inflate away. {chain.name} ({chain.ticker}) is proof-of-work money issued on an open
          ledger that anyone can audit — including through this site.
        </p>
        <p>
          <strong className="text-foreground">Verify, don't trust.</strong> Every number on this
          site is read from our own fully-synced node and indexer. No third-party data vendors sit
          between you and the chain, and the same REST API this site reads is public for you to read
          too.
        </p>
        <p>
          <strong className="text-foreground">Individuals first.</strong> Mining, running a node,
          holding keys, and moving value must remain accessible to individuals, not just to
          institutions. Tools that make the chain legible are part of that.
        </p>
        <p>
          <strong className="text-foreground">Open by default.</strong> The chain, the Omni layer-2
          token protocol on top of it, and the infrastructure that serves them are documented
          publicly at{" "}
          <a
            href={chain.links[0].url}
            target="_blank"
            rel="noreferrer"
            className="text-primary hover:underline"
          >
            {chain.links[0].url.replace("https://", "")}
          </a>
          .
        </p>
        <p>
          {chain.name} is part of the{" "}
          <a
            href="https://honest.money"
            target="_blank"
            rel="noreferrer"
            className="text-primary hover:underline"
          >
            honest.money
          </a>{" "}
          ecosystem.
        </p>
      </div>
      <div className="mt-10">
        <Link
          to="/$chain"
          params={{ chain: chain.id }}
          className="inline-flex items-center rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90"
        >
          ← Back to dashboard
        </Link>
      </div>
    </div>
  );
}
