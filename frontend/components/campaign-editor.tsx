"use client";

import { useRef, useState, type FormEvent } from "react";

import { BUTTON_STYLE } from "@/lib/styles";
import { IMAGE_TYPES, MAX_CAMPAIGN_IMAGES, MAX_IMAGE_BYTES, type CampaignEdit, type EditChallenge } from "@/lib/campaign-media";
import type { ChainCampaign } from "@/lib/adelanto-live";
import { useWallet, type Connection } from "./wallet-context";

const route = "/api/adelanto/media";
const inputStyle = "w-full border border-primary-container bg-surface px-space-sm py-space-xs";
export type PhotoSelection = { file: File | null; alt: string };

async function request<T>(body: BodyInit, contentType?: string): Promise<T> {
  const response = await fetch(route, { method: "POST", body, headers: contentType ? { "Content-Type": contentType } : undefined });
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(result?.error ?? (response.status === 413 ? "La imagen supera el tamaño permitido." : "No se pudo guardar."));
  }
  return result;
}

async function editCampaign(id: string, { address, wallet }: Connection, edit: CampaignEdit, file?: File) {
  if (await wallet.getChangeAddress() !== address) throw new Error("Cambiaste de cuenta. Volvé a conectar tu billetera.");
  const input = { id, address, edit };
  const { revision, expires, message } = await request<EditChallenge>(JSON.stringify(input), "application/json");
  const proof = await wallet.signData(message, address);
  const body = new FormData();
  body.set("payload", JSON.stringify({ ...input, revision, expires, proof }));
  if (file) body.set("image", file);
  await request(body);
}

export function photoSelectionError(file: File, alt: string): string | undefined {
  if (!file.size || file.size > MAX_IMAGE_BYTES || !IMAGE_TYPES.some(type => type === file.type)) {
    return "Elegí una imagen JPEG, PNG o WebP de hasta 4 MiB.";
  }
  if (!alt.trim() || alt.trim().length > 200) return "Escribí un texto alternativo para la foto.";
}

export async function uploadCampaignPhoto(id: string, connection: Connection, { file, alt }: PhotoSelection) {
  if (!file) throw new Error("Elegí una foto.");
  const problem = photoSelectionError(file, alt);
  if (problem) throw new Error(problem);
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", await file.arrayBuffer()));
  const digest = Array.from(bytes, value => value.toString(16).padStart(2, "0")).join("");
  await editCampaign(id, connection, { kind: "upload", alt, digest }, file);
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

export function CampaignEditor({ campaign, refresh }: { campaign: ChainCampaign; refresh: () => void }) {
  const { state } = useWallet();
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const [notice, setNotice] = useState<{ message: string; error?: boolean }>();
  const [selection, setSelection] = useState<PhotoSelection>({ file: null, alt: "" });
  const [fileInputKey, setFileInputKey] = useState(0);

  if (state.step !== "connected" || !campaign.isMerchant) return null;
  const { connection } = state;

  async function save(action: () => Promise<void>, resetPhoto = false) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setNotice({ message: "Confirmá la edición en tu billetera…" });
    try {
      await action();
      if (resetPhoto) {
        setSelection({ file: null, alt: "" });
        setFileInputKey(key => key + 1);
      }
      setNotice({ message: "Presentación guardada." });
      refresh();
    } catch (error) {
      const failure = error as { message?: string; info?: string; code?: number };
      setNotice({ message: failure.info || failure.message || "No se pudo guardar la presentación.", error: true });
      refresh();
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  function saveDetails(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const fields = { shop: String(data.get("shop")), neighborhood: String(data.get("neighborhood")), purpose: String(data.get("purpose")) };
    void save(() => editCampaign(campaign.id, connection, { kind: "presentation", fields }));
  }

  return (
    <details id="presentacion" className="flex flex-col border border-primary-container bg-surface-container-lowest p-space-md">
      <summary className="cursor-pointer font-headline-sm text-headline-sm text-primary">Editar presentación</summary>
      <div className="mt-space-md flex flex-col gap-space-md">
        <form className="flex flex-col gap-space-sm" onSubmit={saveDetails}>
          <label className="flex flex-col gap-space-xs">
            Comercio
            <input className={inputStyle} name="shop" defaultValue={campaign.shop} required maxLength={80} disabled={busy} />
          </label>
          <label className="flex flex-col gap-space-xs">
            Barrio
            <input className={inputStyle} name="neighborhood" defaultValue={campaign.neighborhood} required maxLength={80} disabled={busy} />
          </label>
          <label className="flex flex-col gap-space-xs">
            Para qué es la campaña
            <textarea className={inputStyle} name="purpose" defaultValue={campaign.purpose} required maxLength={300} disabled={busy} />
          </label>
          <button className={BUTTON_STYLE.secondary} disabled={busy}>Guardar datos del comercio</button>
        </form>
        {campaign.photos.length > 0 && (
          <ul aria-label="Fotos publicadas" className="flex flex-col gap-space-sm">
            {campaign.photos.map((photo, index) => (
              <li key={photo.path} className="flex flex-wrap items-center gap-space-sm">
                <span>{photo.alt}{index === 0 ? " (portada)" : ""}</span>
                {index > 0 && (
                  <button type="button" className="underline" disabled={busy}
                    onClick={() => void save(() => editCampaign(campaign.id, connection, { kind: "cover", path: photo.path }))}>
                    Usar como portada
                  </button>
                )}
                <button type="button" className="underline" disabled={busy}
                  onClick={() => void save(() => editCampaign(campaign.id, connection, { kind: "remove", path: photo.path }))}>
                  Quitar foto
                </button>
              </li>
            ))}
          </ul>
        )}
        {campaign.photos.length < MAX_CAMPAIGN_IMAGES ? (
          <form className="flex flex-col gap-space-sm" onSubmit={event => {
            event.preventDefault();
            void save(() => uploadCampaignPhoto(campaign.id, connection, selection), true);
          }}>
            <PhotoFields key={fileInputKey} value={selection} onChange={setSelection} disabled={busy} />
            <button className={BUTTON_STYLE.primary} disabled={busy || !selection.file || !selection.alt.trim()}>Publicar foto</button>
          </form>
        ) : <p>La galería tiene ocho fotos. Quitá una para poder subir otra.</p>}
        {notice && <p role={notice.error ? "alert" : "status"}>{notice.message}</p>}
      </div>
    </details>
  );
}
