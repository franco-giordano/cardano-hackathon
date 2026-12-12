import { createProvider, type ChainProvider, type ProviderConfig } from "cardano-hackathon-off-chain/node";

let llamadas = 0;

/** The HTTP requests this process has sent to the indexer since it started. */
export function llamadasAlIndexador(): number {
  return llamadas;
}

/** True when `ADELANTO_MEDIR=1` asks the server to log every request it sends to the indexer. */
export const midiendo = process.env.ADELANTO_MEDIR === "1";

type Pedido = { method?: string; url?: string };
type ClienteHttp = { interceptors: { request: { use(alEnviar: (pedido: Pedido) => Pedido): unknown } } };

/**
 * The chain provider of the environment, counting what it sends. On a public
 * network every request is charged to the one Demeter key all visitors share,
 * so the count is what a screen costs.
 *
 * It counts HTTP requests and not provider calls: one call can take several
 * (Blockfrost reads a transaction in two, a long list in one per page). Mesh
 * keeps its HTTP client in a field its types do not show, so a provider
 * without it is left uncounted instead of failing.
 */
export function crearProveedor(config: ProviderConfig): ChainProvider {
  const provider = createProvider(config);
  const http = (provider as unknown as { _axiosInstance?: ClienteHttp })._axiosInstance;
  http?.interceptors.request.use((pedido) => {
    llamadas++;
    if (midiendo) {
      // The path alone: on Demeter the host carries the API key.
      const ruta = (pedido.url ?? "").split("?")[0].replace(/[0-9a-z_]{50,}/g, (largo) => `${largo.slice(0, 12)}…`);
      console.log(`  indexador #${llamadas} ${(pedido.method ?? "get").toUpperCase()} ${ruta}`);
    }
    return pedido;
  });
  return provider;
}
