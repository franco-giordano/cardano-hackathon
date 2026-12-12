import {
  AdelantoError, catalogo, configuracionPublica, enviar, estadoTx, preparar, verCanje,
} from "@/lib/adelanto-server";
import { llamadasAlIndexador, midiendo } from "@/lib/indexador";

function respuestaError(error: unknown) {
  if (error instanceof AdelantoError) return Response.json({ error: error.message }, { status: error.status });
  console.error("Adelanto", error instanceof Error ? error.message : "Error desconocido");
  return Response.json({
    error: "La red no pudo completar la operación. Revisá el estado de la campaña, el saldo y el colateral de tu billetera.",
  }, { status: 422 });
}

/**
 * Answers a request and, when measuring, logs what it cost the indexer. The
 * count is of the whole process while the request ran, so it is the request's
 * own only when no other one overlaps it.
 */
async function responder(pedido: string, resolver: () => unknown) {
  const antes = llamadasAlIndexador();
  try {
    return Response.json(await resolver());
  } catch (error) {
    return respuestaError(error);
  } finally {
    if (midiendo) {
      const corto = pedido.replace(/[0-9a-z_]{50,}/g, (largo) => `${largo.slice(0, 12)}…`);
      console.log(`api ${corto} → ${llamadasAlIndexador() - antes} llamadas al indexador`);
    }
  }
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  return responder(`GET ?${params}`, () => {
    if (params.has("config")) return configuracionPublica();
    const hash = params.get("tx");
    if (hash) return estadoTx(hash);
    const draft = params.get("draft");
    if (draft) return verCanje(draft);
    return catalogo(params.get("id"), params.get("address"));
  });
}

export async function POST(request: Request) {
  return responder("POST", async () => {
    const raw = await request.text();
    if (raw.length > 40_000) throw new AdelantoError("La solicitud supera el tamaño permitido.", 413);
    const body = JSON.parse(raw);
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new AdelantoError("Solicitud inválida.");
    return body.draft === undefined ? preparar(body) : enviar(body);
  });
}
