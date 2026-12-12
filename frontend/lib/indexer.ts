import { createProvider, type ChainProvider, type ProviderConfig } from "cardano-hackathon-off-chain/node";
import { submitTimeout } from "./submission";

let calls = 0;

/** The HTTP requests this process has sent to the indexer since it started. */
export function indexerCallCount(): number {
  return calls;
}

/** True when `ADELANTO_MEASURE=1` asks the server to log every request it sends to the indexer. */
export const measuring = process.env.ADELANTO_MEASURE === "1";

type HttpRequest = { method?: string; url?: string; timeout?: number };
type HttpClient = { interceptors: { request: { use(onSend: (request: HttpRequest) => HttpRequest): unknown } } };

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
export function createCountingProvider(config: ProviderConfig): ChainProvider {
  const provider = createProvider(config);
  const http = (provider as unknown as { _axiosInstance?: HttpClient })._axiosInstance;
  http?.interceptors.request.use((request) => {
    calls++;
    if (request.method === "post" && (request.url === "tx/submit" || request.url === "/tx/submit")) {
      request.timeout = submitTimeout;
    }
    if (measuring) {
      // The path alone: on Demeter the host carries the API key.
      const path = (request.url ?? "").split("?")[0].replace(/[0-9a-z_]{50,}/g, (long) => `${long.slice(0, 12)}…`);
      console.log(`  indexer #${calls} ${(request.method ?? "get").toUpperCase()} ${path}`);
    }
    return request;
  });
  return provider;
}
