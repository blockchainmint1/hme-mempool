import { createFileRoute, Link } from "@tanstack/react-router";
import { backendHost } from "@/lib/docs/utxo-api-spec";
import { chainHead } from "@/lib/head";
import { useUtxo } from "@/lib/utxo/use-utxo";

export const Route = createFileRoute("/$chain/about")({
  head: ({ params }) =>
    chainHead(params.chain, (c) => ({
      title: `About — ${c.ticker} Mempool`,
      description: `What the ${c.name} mempool is, how it works, and the data sources behind it.`,
    })),
  component: AboutPage,
});

const hex = (n: number) => `0x${n.toString(16).padStart(2, "0")}`;

function AboutPage() {
  const { chain } = useUtxo();
  const host = backendHost(chain);
  return (
    <div className="max-w-3xl mx-auto px-4 py-10">
      <h1 className="font-display text-4xl mb-4">About {chain.ticker} Mempool</h1>
      <p className="text-muted-foreground leading-relaxed">
        {chain.ticker} Mempool is a real-time view of the{" "}
        <a
          href={chain.site.url}
          target="_blank"
          rel="noreferrer"
          className="text-primary hover:underline"
        >
          {chain.name}
        </a>{" "}
        chain: projected next blocks, fee bands, mining and pool statistics, addresses and
        transactions, with{" "}
        <strong className="text-foreground">
          first-class decoding for Omni Layer token activity
        </strong>{" "}
        carried in {chain.ticker} OP_RETURN outputs. It is one of three mempools on this site,
        alongside its sister chains in the honest.money ecosystem; the search box finds a block,
        transaction or address on whichever chain it belongs to.
      </p>

      <h2 className="font-display text-2xl mt-8 mb-3">Where the data comes from</h2>
      <p className="text-muted-foreground leading-relaxed">
        Chain data is read from our own infrastructure at{" "}
        <code className="font-mono text-foreground">{host}</code>: a fully synced {chain.ticker}{" "}
        node (Litecoin fork, Scrypt proof of work, 3-minute target), a custom Esplora-compatible
        address indexer, and the mempool backend on top. No third-party explorer sits in the path.
        Pages refresh every 10 seconds; the status pill on the dashboard shows when a refresh failed
        and the figures on screen are the last known ones. The USD price is the one outside source:
        it comes from {chain.priceSource === "bitmart" ? "BitMart" : "CoinMarketCap"}, and is simply
        absent when no quote is available.
      </p>

      <h2 className="font-display text-2xl mt-8 mb-3">OP_RETURN and the Omni Layer</h2>
      <p className="text-muted-foreground leading-relaxed">
        {chain.ticker} carries token activity through the Omni Layer protocol: regular transactions
        whose OP_RETURN output begins with the ASCII magic{" "}
        <code className="font-mono text-foreground">"omni"</code> (0x6f 0x6d 0x6e 0x69), followed by
        a binary version, type and payload. This site decodes:
      </p>
      <ul className="list-disc pl-6 space-y-1 text-muted-foreground text-sm mt-2">
        <li>Simple Send (type 0), Send All (type 4) and Send to Many (type 7)</li>
        <li>Create Property Fixed (type 50) and Managed (type 54)</li>
        <li>Grant (55), Revoke (56), Close Crowdsale (53), Change Issuer (70)</li>
      </ul>
      <p className="text-muted-foreground leading-relaxed mt-3">
        Unknown payload types are shown as raw hex so they are still visible.
        {chain.omniTokens
          ? " Token balances appear on address pages, from the indexer's Omni scanner."
          : ""}
      </p>

      <h2 className="font-display text-2xl mt-8 mb-3">Network</h2>
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 text-sm font-mono">
        <dt className="text-muted-foreground">P2PKH prefix</dt>
        <dd>
          {hex(chain.pubKeyHash)} ({chain.addressPrefix}…)
        </dd>
        <dt className="text-muted-foreground">P2SH prefix</dt>
        <dd>{hex(chain.scriptHash)}</dd>
        <dt className="text-muted-foreground">Bech32 prefix</dt>
        <dd>{chain.bech32Hrp}1…</dd>
        {chain.coinType != null && (
          <>
            <dt className="text-muted-foreground">Coin type</dt>
            <dd>{chain.coinType}</dd>
          </>
        )}
        <dt className="text-muted-foreground">Block time</dt>
        <dd>{chain.blockTimeSec / 60} minutes</dd>
        <dt className="text-muted-foreground">Retarget</dt>
        <dd>every {chain.retargetBlocks.toLocaleString("en-US")} blocks</dd>
      </dl>

      <h2 className="font-display text-2xl mt-8 mb-3">The ecosystem</h2>
      <ul className="list-disc pl-6 space-y-1 text-muted-foreground text-sm">
        <li>
          <a
            href={chain.site.url}
            className="text-primary hover:underline"
            target="_blank"
            rel="noreferrer"
          >
            {chain.site.label}
          </a>{" "}
          — chain home
        </li>
        <li>
          <a
            href={chain.explorer}
            className="text-primary hover:underline"
            target="_blank"
            rel="noreferrer"
          >
            {chain.explorer.replace("https://", "")}
          </a>{" "}
          — block explorer
        </li>
        {chain.links.map((link) => (
          <li key={link.url}>
            <a
              href={link.url}
              className="text-primary hover:underline"
              target="_blank"
              rel="noreferrer"
            >
              {link.label}
            </a>
          </li>
        ))}
        <li>
          <a
            href="https://honest.money"
            className="text-primary hover:underline"
            target="_blank"
            rel="noreferrer"
          >
            honest.money
          </a>{" "}
          — the umbrella ecosystem
        </li>
      </ul>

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
