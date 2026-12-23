import { createFileRoute } from "@tanstack/react-router";
import { errorResponse, optionsHandler } from "@/lib/api/cors";
import { UTXO_CHAINS, isUtxoChainId } from "@/lib/chains";
import { handleUtxoApi } from "@/lib/utxo/api.server";

// The whole public REST API of a UTXO chain: /<chain>/api/* and
// /<chain>/api/v1/*. The legacy hosts (mempool.texitcoin.org/api/...) are
// rewritten onto these paths in server.ts.
async function handle({
  params,
  request,
}: {
  params: { chain: string; _splat?: string };
  request: Request;
}) {
  if (!isUtxoChainId(params.chain)) return errorResponse("Not found", 404);
  const rest = params._splat ? `/${params._splat.replace(/\/+$/, "")}` : "";
  // The bare API root has always opened the documentation.
  if (!rest) {
    return new Response(null, { status: 302, headers: { location: `/${params.chain}/docs` } });
  }
  return handleUtxoApi(UTXO_CHAINS[params.chain], rest, request);
}

export const Route = createFileRoute("/$chain/api/$")({
  server: {
    handlers: {
      OPTIONS: optionsHandler,
      GET: handle,
      POST: handle,
    },
  },
});
