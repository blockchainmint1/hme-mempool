import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { Copy, Globe, Radio } from "lucide-react";
import {
  apiOrigin,
  backendHost,
  restGroups,
  wsGroups,
  type Endpoint,
  type EndpointGroup,
} from "@/lib/docs/utxo-api-spec";
import { chainHead } from "@/lib/head";
import { useUtxo } from "@/lib/utxo/use-utxo";

export const Route = createFileRoute("/$chain/docs")({
  head: ({ params }) =>
    chainHead(params.chain, (c) => ({
      title: `API docs — ${c.ticker} Mempool`,
      description: `Public REST API for ${c.name}: chain tip, blocks, transactions, addresses, mempool, fees, mining, price and supply. No key required; follows mempool.space patterns.`,
    })),
  component: DocsPage,
});

function DocsPage() {
  const { chain } = useUtxo();
  const [tab, setTab] = useState<"rest" | "ws">("rest");
  const groups = tab === "rest" ? restGroups(chain) : wsGroups(chain);
  const origin = apiOrigin(chain);
  const legacyHost = chain.legacyHosts[0];
  return (
    <div className="max-w-7xl mx-auto px-4 py-6">
      <div className="mb-6">
        <div className="text-[10px] uppercase tracking-widest text-muted-foreground">
          Developers
        </div>
        <h1 className="font-display text-3xl md:text-4xl font-semibold mt-1">
          {chain.ticker} Mempool API
        </h1>
        <p className="mt-2 text-sm text-muted-foreground max-w-3xl">
          Free, open, no API key required. Follows{" "}
          <a
            href="https://mempool.space/docs/api"
            target="_blank"
            rel="noreferrer"
            className="text-info hover:underline"
          >
            mempool.space
          </a>{" "}
          patterns, with Esplora-compatible paths under both{" "}
          <span className="font-mono text-foreground">/api</span> and{" "}
          <span className="font-mono text-foreground">/api/v1</span>. The pages on this site read
          the same API. Point your client or wallet at{" "}
          <span className="font-mono text-foreground">{origin}</span>; the original{" "}
          <span className="font-mono text-foreground">{legacyHost}/api</span> and{" "}
          <span className="font-mono text-foreground">{backendHost(chain)}/api</span> addresses keep
          answering. Please cache responses and respect the rate limits.
        </p>
        <div className="mt-4 inline-flex rounded-md border border-border bg-surface-2 p-1 text-xs">
          <button
            type="button"
            aria-pressed={tab === "rest"}
            onClick={() => setTab("rest")}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm font-medium transition-colors ${
              tab === "rest"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Globe className="size-3.5" /> REST
          </button>
          <button
            type="button"
            aria-pressed={tab === "ws"}
            onClick={() => setTab("ws")}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm font-medium transition-colors ${
              tab === "ws"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Radio className="size-3.5" /> WebSocket
          </button>
        </div>
      </div>

      <div className="grid lg:grid-cols-[200px_1fr] gap-6">
        <nav className="space-y-1 text-xs lg:sticky lg:top-28 lg:self-start">
          {groups.map((g) => (
            <a
              key={g.id}
              href={`#${g.id}`}
              className="block px-2 py-1.5 rounded-sm text-muted-foreground hover:text-foreground hover:bg-surface-2"
            >
              {g.title}
            </a>
          ))}
        </nav>
        <div className="space-y-8 min-w-0">
          {groups.map((g) => (
            <GroupBlock key={g.id} group={g} kind={tab} origin={origin} />
          ))}
        </div>
      </div>
    </div>
  );
}

function GroupBlock({
  group,
  kind,
  origin,
}: {
  group: EndpointGroup;
  kind: "rest" | "ws";
  origin: string;
}) {
  return (
    <section id={group.id} className="scroll-mt-28">
      <h2 className="font-display text-xl font-semibold">{group.title}</h2>
      <p className="text-sm text-muted-foreground mt-1">{group.description}</p>
      <div className="mt-4 space-y-3">
        {group.endpoints.map((e, i) => (
          <EndpointRow
            key={i}
            method={e.method}
            path={e.path}
            summary={e.summary}
            example={e.example}
            kind={kind}
            origin={origin}
          />
        ))}
      </div>
    </section>
  );
}

function EndpointRow({
  method,
  path,
  summary,
  example,
  kind,
  origin,
}: Endpoint & { kind: "rest" | "ws"; origin: string }) {
  const [copied, setCopied] = useState(false);
  const fullUrl = kind === "rest" ? `${origin}${path}` : path;
  const curl =
    kind === "rest"
      ? `curl -s ${method === "POST" ? "-X POST --data-binary @tx.hex " : ""}"${origin}${path.replace(/:(\w+)/g, "<$1>")}"`
      : path;
  return (
    <div className="bg-surface-2 border border-border rounded-md overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 px-3 py-2 border-b border-border">
        <span
          className={`font-mono text-[10px] uppercase font-semibold px-1.5 py-0.5 rounded-sm ${
            method === "GET"
              ? "bg-success/20 text-success"
              : method === "POST"
                ? "bg-warning/20 text-warning"
                : "bg-info/20 text-info"
          }`}
        >
          {method}
        </span>
        <code className="font-mono text-xs flex-1 break-all">{fullUrl}</code>
        <button
          onClick={async () => {
            await navigator.clipboard.writeText(curl);
            setCopied(true);
            setTimeout(() => setCopied(false), 1200);
          }}
          className="text-[11px] inline-flex items-center gap-1 px-2 py-0.5 rounded-sm border border-border hover:border-primary"
          title="Copy curl"
        >
          <Copy className="size-3" /> {copied ? "copied" : "copy"}
        </button>
      </div>
      <div className="px-3 py-2 text-sm text-muted-foreground">{summary}</div>
      {example && (
        <pre className="px-3 py-2 bg-background/40 border-t border-border text-[11px] font-mono overflow-x-auto whitespace-pre">
          {example}
        </pre>
      )}
    </div>
  );
}
