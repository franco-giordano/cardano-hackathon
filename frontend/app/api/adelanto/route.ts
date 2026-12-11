import {
  AdelantoError, catalogo, configuracionPublica, enviar, estadoTx, preparar, verCanje,
} from "@/lib/adelanto-server";

function respuestaError(error: unknown) {
  if (error instanceof AdelantoError) return Response.json({ error: error.message }, { status: error.status });
  console.error("Adelanto", error instanceof Error ? error.message : "Error desconocido");
  return Response.json({
    error: "La red no pudo completar la operación. Revisá el estado de la campaña, el saldo y el colateral de tu billetera.",
  }, { status: 422 });
}

export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    if (params.has("config")) return Response.json(configuracionPublica());
    const hash = params.get("tx");
    if (hash) return Response.json(await estadoTx(hash));
    const draft = params.get("draft");
    if (draft) return Response.json(await verCanje(draft));
    return Response.json(await catalogo(params.get("id"), params.get("address")));
  } catch (error) {
    return respuestaError(error);
  }
}

export async function POST(request: Request) {
  try {
    const raw = await request.text();
    if (raw.length > 40_000) throw new AdelantoError("La solicitud supera el tamaño permitido.", 413);
    const body = JSON.parse(raw);
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new AdelantoError("Solicitud inválida.");
    return Response.json(await (body.draft === undefined ? preparar(body) : enviar(body)));
  } catch (error) {
    return respuestaError(error);
  }
}
