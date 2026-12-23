import { createFileRoute, Link, notFound, redirect } from "@tanstack/react-router";
import { legacyScanTarget } from "@/lib/scan-compat/paths";
import { SearchBar } from "@/components/SearchBar";

export const Route = createFileRoute("/zcu/$")({
  // Links from the retired scan.zerochill.com explorer open the matching page here
  // (the legacy host forwards /address/0x…/tokens to /zcu/address/0x…/tokens).
  beforeLoad: ({ location }) => {
    const target = legacyScanTarget(location.pathname.replace(/^\/zcu(?=\/|$)/, ""));
    // A real 404, so unmapped old links are not reported as healthy pages.
    if (!target) throw notFound();
    switch (target.to) {
      case "/address/$addr":
        throw redirect({
          to: "/zcu/address/$addr",
          params: { addr: target.addr },
          statusCode: 301,
        });
      case "/token/$addr":
        throw redirect({ to: "/zcu/token/$addr", params: { addr: target.addr }, statusCode: 301 });
      case "/tx/$txid":
        throw redirect({ to: "/zcu/tx/$txid", params: { txid: target.txid }, statusCode: 301 });
      case "/block/$hash":
        throw redirect({ to: "/zcu/block/$hash", params: { hash: target.hash }, statusCode: 301 });
      case "/verify":
        throw redirect({ to: "/zcu/verify", search: { address: "" }, statusCode: 301 });
      default:
        // "/blocks" → "/zcu/blocks"; the router resolves the built path.
        throw redirect({ to: `/zcu${target.to}` as "/zcu/blocks", statusCode: 301 });
    }
  },
  head: () => ({
    meta: [
      { title: "Page Not Found — ZCU Mempool" },
      {
        name: "description",
        content:
          "This ZCU Mempool page could not be found. Browse Zero Chill Units blocks, transactions and addresses.",
      },
      { property: "og:title", content: "Page Not Found — ZCU Mempool" },
      {
        property: "og:description",
        content: "Browse the Zero Chill Units chain from the ZCU Mempool dashboard.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: CatchAll,
  notFoundComponent: CatchAll,
});

function CatchAll() {
  return (
    <div className="max-w-2xl mx-auto px-4 py-16 text-center">
      <h1 className="font-display text-5xl text-primary">404</h1>
      <h2 className="font-display text-xl mt-2">Not on the chain</h2>
      <p className="text-sm text-muted-foreground mt-2">
        That URL doesn't match a known route. Search for a block, transaction, or address instead.
      </p>
      <div className="mt-6">
        <SearchBar size="lg" autoFocus />
      </div>
      <div className="mt-4">
        <Link to="/zcu" className="text-sm text-info hover:underline">
          ← back to the dashboard
        </Link>
      </div>
    </div>
  );
}
