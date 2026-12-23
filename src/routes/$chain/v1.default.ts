import { createFileRoute } from "@tanstack/react-router";
import { errorResponse, optionsHandler } from "@/lib/api/cors";
import { UTXO_CHAINS, isUtxoChainId } from "@/lib/chains";
import { legacyPriceDefault } from "@/lib/utxo/api.server";

// The old iOS/Android TEXITcoin app hardcodes GET /v1/default on
// price.texitcoin.org and reads `json.price` as a bare number. That host is a
// TXC legacy host, so the request arrives here as /txc/v1/default.
export const Route = createFileRoute("/$chain/v1/default")({
  server: {
    handlers: {
      OPTIONS: optionsHandler,
      GET: async ({ params }) => {
        if (!isUtxoChainId(params.chain)) return errorResponse("Not found", 404);
        return legacyPriceDefault(UTXO_CHAINS[params.chain]);
      },
    },
  },
});
