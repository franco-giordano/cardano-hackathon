import sharp from "sharp";

import { IMAGE_TYPES, MAX_IMAGE_BYTES } from "./campaign-media";

const formats = { jpeg: "image/jpeg", png: "image/png", webp: "image/webp" } as const;

export async function normalizeCampaignImage(source: Buffer, mime?: string) {
  if (!source.length || source.length > MAX_IMAGE_BYTES || (mime && !IMAGE_TYPES.some(type => type === mime))) {
    throw new Error("Formato o tamaño de imagen inválido.");
  }
  const image = sharp(source, { limitInputPixels: 24_000_000, failOn: "warning" });
  const { format, pages } = await image.metadata();
  if (!format || !Object.hasOwn(formats, format) || (mime && formats[format as keyof typeof formats] !== mime) ||
    (pages ?? 1) > 1) {
    throw new Error("La imagen debe ser JPEG, PNG o WebP estática.");
  }
  return image.rotate().resize(960, 640, { fit: "cover" }).webp({ quality: 85 }).toBuffer();
}
