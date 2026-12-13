"use client";

import { IMAGE_TYPES, MAX_IMAGE_BYTES } from "@/lib/campaign-media";

import { FIELD_STYLE } from "@/lib/styles";

const LABEL = "flex flex-col gap-space-xs font-label-md text-label-md text-on-surface";
// The browser's own "choose file" button, as one of the pills.
const FILE = "w-full rounded-field bg-surface-container p-space-sm font-body-sm text-body-sm font-normal text-on-surface-variant transition-colors duration-200 file:mr-space-sm file:rounded-full file:border-0 file:bg-on-surface file:px-space-md file:py-space-sm file:font-label-md file:text-label-md file:text-inverse-on-surface hover:bg-surface-container-high disabled:opacity-60";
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
      <label className={LABEL}>
        Foto (JPEG, PNG o WebP, hasta 4 MiB)
        <input className={FILE} type="file" accept={IMAGE_TYPES.join(",")} disabled={disabled}
          onChange={event => onChange({ ...value, file: event.target.files?.[0] ?? null })} />
      </label>
      <label className={LABEL}>
        Texto alternativo
        <input className={`${FIELD_STYLE} font-normal`} value={value.alt} maxLength={200} disabled={disabled}
          onChange={event => onChange({ ...value, alt: event.target.value })}
          placeholder="Describí qué se ve en la foto" />
      </label>
    </>
  );
}
