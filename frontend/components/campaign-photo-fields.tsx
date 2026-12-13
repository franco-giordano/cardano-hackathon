"use client";

import { IMAGE_TYPES, MAX_IMAGE_BYTES } from "@/lib/campaign-media";

const inputStyle = "w-full border border-primary-container bg-surface px-space-sm py-space-xs";
export type PhotoSelection = { file: File | null; alt: string };

export function photoSelectionError(file: File, alt: string): string | undefined {
  if (!file.size || file.size > MAX_IMAGE_BYTES || !IMAGE_TYPES.some(type => type === file.type)) {
    return "Elegí una imagen JPEG, PNG o WebP de hasta 4 MiB.";
  }
  if (!alt.trim() || alt.trim().length > 200) return "Escribí un texto alternativo para la foto.";
}

export async function photoDigest(file: File) {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", await file.arrayBuffer()));
  return Array.from(bytes, value => value.toString(16).padStart(2, "0")).join("");
}

export async function sendPhotoEdit(payload: object, file?: File) {
  const body = new FormData();
  body.set("payload", JSON.stringify(payload));
  if (file) body.set("image", file);
  const response = await fetch("/api/adelanto/media", { method: "POST", body });
  if (!response.ok) {
    const result = await response.json().catch(() => null);
    throw new Error(result?.error ?? (response.status === 413 ? "La imagen supera el tamaño permitido." : "No se pudo guardar la presentación."));
  }
}

export function PhotoFields({ value, onChange, disabled }: {
  value: PhotoSelection;
  onChange: (value: PhotoSelection) => void;
  disabled: boolean;
}) {
  return (
    <>
      <label className="flex flex-col gap-space-xs">
        Foto (JPEG, PNG o WebP, hasta 4 MiB)
        <input className={inputStyle} type="file" accept={IMAGE_TYPES.join(",")} disabled={disabled}
          onChange={event => onChange({ ...value, file: event.target.files?.[0] ?? null })} />
      </label>
      <label className="flex flex-col gap-space-xs">
        Texto alternativo
        <input className={inputStyle} value={value.alt} maxLength={200} disabled={disabled}
          onChange={event => onChange({ ...value, alt: event.target.value })}
          placeholder="Describí qué se ve en la foto" />
      </label>
    </>
  );
}
