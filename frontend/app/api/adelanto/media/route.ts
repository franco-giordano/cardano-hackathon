import { createHash, randomUUID } from "node:crypto";
import { checkSignature } from "cardano-hackathon-off-chain/node";
import { z } from "zod";

import { AdelantoError, campaignEditContext, openingPhotoContext } from "@/lib/adelanto-server";
import { normalizeCampaignImage } from "@/lib/campaign-image-server";
import { campaignEdit, MAX_CAMPAIGN_IMAGES, MAX_IMAGE_BYTES } from "@/lib/campaign-media";
import { campaignId } from "@/lib/storage/import-campaigns";
import { StorageConflict, StorageUnavailable } from "@/lib/storage/types";

const challengeLifetime = 5 * 60 * 1000;
const challengeInput = z.object({
  id: z.string().regex(campaignId),
  address: z.string().max(120),
  edit: campaignEdit,
});
const hex = z.string().min(2).max(8192).regex(/^(?:[a-f0-9]{2})+$/i);
const signedInput = challengeInput.extend({
  revision: z.uuid().nullable(),
  expires: z.number().int(),
  proof: z.object({ key: hex, signature: hex }),
});

function message(origin: string, chain: string, input: z.infer<typeof challengeInput>, revision: string | null, expires: number) {
  return "Adelanto · Editar campaña\n" + JSON.stringify({
    origin, chain, campaign: input.id, address: input.address, revision, expires, change: input.edit,
  });
}

async function boundedBody(request: Request, limit: number) {
  if (Number(request.headers.get("content-length")) > limit) {
    throw new AdelantoError("La solicitud supera el tamaño permitido.", 413);
  }
  const reader = request.body?.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  if (reader) {
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > limit) {
          await reader.cancel();
          throw new AdelantoError("La solicitud supera el tamaño permitido.", 413);
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
  }
  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new Response(body, { headers: request.headers });
}

async function respond(action: () => Promise<unknown>) {
  try {
    return Response.json(await action(), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof AdelantoError) return Response.json({ error: error.message }, { status: error.status });
    if (error instanceof StorageConflict) {
      return Response.json({ error: "La presentación cambió. Actualizá la página y volvé a intentar." }, { status: 409 });
    }
    if (error instanceof SyntaxError || error instanceof z.ZodError) {
      return Response.json({ error: "Revisá los datos de la presentación y el texto alternativo." }, { status: 400 });
    }
    if (!(error instanceof StorageUnavailable)) console.error("Campaign media request failed");
    return Response.json({ error: "No se pudo guardar la presentación. Volvé a intentar." }, { status: 503 });
  }
}

async function imageFrom(file: FormDataEntryValue | null) {
  if (!(file instanceof File) || file.size > MAX_IMAGE_BYTES) {
    throw new AdelantoError("Elegí una imagen de hasta 4 MiB.", 413);
  }
  const source = Buffer.from(await file.arrayBuffer());
  const digest = createHash("sha256").update(source).digest("hex");
  return { source, digest, mime: file.type };
}

function normalize({ source, mime }: Awaited<ReturnType<typeof imageFrom>>) {
  return normalizeCampaignImage(source, mime).catch(() => {
    throw new AdelantoError("Elegí una imagen JPEG, PNG o WebP estática y válida.");
  });
}

export function POST(request: Request) {
  return respond(async () => {
    const origin = new URL(request.url).origin;
    const type = request.headers.get("content-type") ?? "";
    if (type.startsWith("application/json")) {
      const input = challengeInput.parse(await (await boundedBody(request, 4096)).json());
      const { chain, gallery } = await campaignEditContext(input.id, input.address);
      const expires = Date.now() + challengeLifetime;
      return { revision: gallery.revision, expires, message: message(origin, chain, input, gallery.revision, expires) };
    }
    if (!type.startsWith("multipart/form-data")) throw new AdelantoError("Solicitud inválida.", 415);
    const body = await boundedBody(request, MAX_IMAGE_BYTES + 32 * 1024);
    const data = await body.formData().catch(() => { throw new AdelantoError("Solicitud inválida."); });
    const payload = data.get("payload");
    if (typeof payload !== "string" || payload.length > 24_000) throw new AdelantoError("Solicitud inválida.");
    const parsed = JSON.parse(payload);
    const file = data.get("image");
    if (parsed?.operation === "request-opening") {
      const image = await imageFrom(file);
      const { media, path } = await openingPhotoContext(parsed, origin, image.digest);
      await media.stage(path, await normalize(image));
      return { saved: true };
    }
    const input = signedInput.parse(parsed);
    const now = Date.now();
    if (input.expires <= now || input.expires > now + challengeLifetime) {
      throw new AdelantoError("La firma venció. Volvé a firmar.", 403);
    }
    const { id, address, revision, edit } = input;
    const { chain, media, gallery } = await campaignEditContext(id, address);
    if (gallery.revision !== revision) throw new StorageConflict();
    const valid = await checkSignature(message(origin, chain, input, revision, input.expires), input.proof, address).catch(() => false);
    if (!valid || input.expires <= Date.now()) throw new AdelantoError("La firma de la billetera no es válida.", 403);

    const photos = gallery.photos;
    if (edit.kind === "upload") {
      if (photos.length >= MAX_CAMPAIGN_IMAGES) throw new AdelantoError("La galería admite hasta ocho fotos.");
      const image = await imageFrom(file);
      if (image.digest !== edit.digest) {
        throw new AdelantoError("La imagen cambió. Volvé a firmar.", 403);
      }
      const bytes = await normalize(image);
      const path = `${chain}/${id}/${randomUUID()}.webp`;
      await media.upload(path, bytes);
      try {
        await media.save(id, revision, [...photos, { path, alt: edit.alt }]);
      } catch (error) {
        // A failed response can also mean the update already committed.
        if (error instanceof StorageConflict) await media.remove(path);
        throw error;
      }
    } else if (edit.kind === "presentation") {
      await media.save(id, revision, photos, edit.fields);
    } else {
      const photo = photos.find(photo => photo.path === edit.path);
      if (!photo) throw new AdelantoError("La foto ya no está en la galería.", 404);
      const other = photos.filter(item => item !== photo);
      await media.save(id, revision, edit.kind === "cover" ? [photo, ...other] : other);
      if (edit.kind === "remove") await media.remove(photo.path);
    }
    return { saved: true };
  });
}
