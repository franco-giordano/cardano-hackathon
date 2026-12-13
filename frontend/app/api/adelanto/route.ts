import {
  AdelantoError, catalog, prepare, publicNetwork, readRedemption, submit, txStatus, openingRequestStatus, requestOpening,
} from "@/lib/adelanto-server";
import { StorageConflict, StorageUnavailable } from "@/lib/storage/types";
import { indexerCallCount, measuring } from "@/lib/indexer";

function errorResponse(error: unknown) {
  if (error instanceof AdelantoError) return Response.json({ error: error.message }, { status: error.status });
  if (error instanceof StorageUnavailable) {
    return Response.json({ error: "El almacenamiento no está disponible. Volvé a intentar." }, { status: 503 });
  }
  if (error instanceof StorageConflict) {
    return Response.json({ error: "La operación cambió. Volvé a intentar." }, { status: 409 });
  }
  console.error("Adelanto request failed");
  return Response.json({
    error: "La red no pudo completar la operación. Revisá el estado de la campaña, el saldo y el colateral de tu billetera.",
  }, { status: 422 });
}

/**
 * Answers a request and, when measuring, logs what it cost the indexer. The
 * count is of the whole process while the request ran, so it is the request's
 * own only when no other one overlaps it.
 */
async function respond(request: string, resolve: () => unknown) {
  const before = indexerCallCount();
  try {
    return Response.json(await resolve());
  } catch (error) {
    return errorResponse(error);
  } finally {
    if (measuring) {
      const short = request.replace(/[0-9a-z_]{50,}/g, (long) => `${long.slice(0, 12)}…`);
      console.log(`api ${short} → ${indexerCallCount() - before} indexer calls`);
    }
  }
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  return respond(`GET ?${params}`, () => {
    if (params.has("config")) return publicNetwork();
    const opening = params.get("opening");
    if (opening) return openingRequestStatus(opening);
    const hash = params.get("tx");
    if (hash) return txStatus(hash);
    const draft = params.get("draft");
    if (draft) return readRedemption(draft);
    return catalog(params.get("id"), params.get("address"));
  });
}

export async function POST(request: Request) {
  return respond("POST", async () => {
    const raw = await request.text();
    if (raw.length > 40_000) throw new AdelantoError("La solicitud supera el tamaño permitido.", 413);
    const body = JSON.parse(raw);
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new AdelantoError("Solicitud inválida.");
    if (body.operation === "catalog") {
      const { id, address, addresses } = body;
      if ((id !== undefined && typeof id !== "string") || typeof address !== "string" || !address) {
        throw new AdelantoError("Faltan datos válidos de la billetera.");
      }
      return catalog(id ?? null, address, addresses);
    }
    if (body.operation === "request-opening") return requestOpening(body, new URL(request.url).origin);
    return body.draft === undefined ? prepare(body) : submit(body);
  });
}
