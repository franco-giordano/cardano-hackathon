"use client";

import { useRef, useState, type FormEvent } from "react";

import { BUTTON_STYLE, CARD_SURFACE_STYLE, CARD_TITLE_STYLE, FIELD_STYLE, LINK_STYLE } from "@/lib/styles";
import { MAX_CAMPAIGN_IMAGES, type CampaignEdit, type EditChallenge } from "@/lib/campaign-media";
import type { ChainCampaign } from "@/lib/adelanto-live";
import { photoDigest, PhotoFields, photoSelectionError, sendPhotoEdit, type PhotoSelection } from "./campaign-photo-fields";
import { Icon } from "./icon";
import { signMessage, useWallet, walletAddresses, type Connection } from "./wallet-context";

const route = "/api/adelanto/media";
const inputStyle = `${FIELD_STYLE} font-normal`;
const labelStyle = "flex flex-col gap-space-xs font-label-md text-label-md text-on-surface";

/** The connected wallet, and the address of the shop it edits as. */
type MerchantWallet = { address: string; connection: Connection };

async function editCampaign(id: string, { address, connection }: MerchantWallet, edit: CampaignEdit, file?: File) {
  const current = await walletAddresses(connection.wallet);
  if (current.address !== address && !current.addresses.includes(address)) {
    throw new Error("Cambiaste de cuenta. Volvé a conectar tu billetera.");
  }
  const input = { id, address, edit };
  const response = await fetch(route, { method: "POST", body: JSON.stringify(input), headers: { "Content-Type": "application/json" } });
  const challenge = await response.json().catch(() => null);
  if (!response.ok) throw new Error(challenge?.error ?? "No se pudo preparar la edición.");
  const { revision, expires, message }: EditChallenge = challenge;
  const proof = await signMessage(connection, message, address);
  await sendPhotoEdit({ ...input, revision, expires, proof }, file);
}

async function uploadCampaignPhoto(id: string, connection: MerchantWallet, { file, alt }: PhotoSelection) {
  if (!file) throw new Error("Elegí una foto.");
  const problem = photoSelectionError(file, alt);
  if (problem) throw new Error(problem);
  await editCampaign(id, connection, { kind: "upload", alt, digest: await photoDigest(file) }, file);
}

export function CampaignEditor({ campaign, refresh }: { campaign: ChainCampaign; refresh: () => void }) {
  const { state } = useWallet();
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const [notice, setNotice] = useState<{ message: string; error?: boolean }>();
  const [selection, setSelection] = useState<PhotoSelection>({ file: null, alt: "" });
  const [fileInputKey, setFileInputKey] = useState(0);

  if (state.step !== "connected" || !campaign.merchantAddress) return null;
  const connection = { connection: state.connection, address: campaign.merchantAddress };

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
    <details id="presentacion" className={`group/editor ${CARD_SURFACE_STYLE}`}>
      <summary className={`flex list-none items-center justify-between gap-space-sm transition-colors duration-200 hover:text-primary [&::-webkit-details-marker]:hidden ${CARD_TITLE_STYLE}`}>
        Editar presentación
        <Icon name="chevron" className="shrink-0 transition-transform duration-300 ease-out-quart group-open/editor:rotate-90" />
      </summary>
      <div className="mt-space-md flex flex-col gap-space-md">
        <form className="flex flex-col gap-space-sm" onSubmit={saveDetails}>
          <label className={labelStyle}>
            Comercio
            <input className={inputStyle} name="shop" defaultValue={campaign.shop} required maxLength={80} disabled={busy} />
          </label>
          <label className={labelStyle}>
            Barrio
            <input className={inputStyle} name="neighborhood" defaultValue={campaign.neighborhood} required maxLength={80} disabled={busy} />
          </label>
          <label className={labelStyle}>
            Para qué es la campaña
            <textarea className={inputStyle} name="purpose" defaultValue={campaign.purpose} required maxLength={300} disabled={busy} />
          </label>
          <button className={BUTTON_STYLE.secondary} disabled={busy} aria-busy={busy}>Guardar datos del comercio</button>
        </form>
        {campaign.photos.length > 0 && (
          <ul aria-label="Fotos publicadas" className="flex flex-col gap-space-sm">
            {campaign.photos.map((photo, index) => (
              <li key={photo.path} className="flex flex-wrap items-center gap-x-space-md gap-y-space-xs rounded-field bg-surface-container-low p-space-sm">
                <span>{photo.alt}{index === 0 ? " (portada)" : ""}</span>
                {index > 0 && (
                  <button type="button" className={LINK_STYLE} disabled={busy}
                    onClick={() => void save(() => editCampaign(campaign.id, connection, { kind: "cover", path: photo.path }))}>
                    Usar como portada
                  </button>
                )}
                <button type="button" className={LINK_STYLE} disabled={busy}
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
            <button className={BUTTON_STYLE.primary} disabled={busy || !selection.file || !selection.alt.trim()} aria-busy={busy}>Publicar foto</button>
          </form>
        ) : <p>La galería tiene ocho fotos. Quitá una para poder subir otra.</p>}
        {notice && (
          <p key={notice.message} role={notice.error ? "alert" : "status"}
            className={`animate-fade-in rounded-field px-space-md py-space-sm font-label-md text-label-md ${
              notice.error ? "bg-error-container text-on-error-container" : "bg-surface-container text-on-surface"
            }`}>
            {notice.message}
          </p>
        )}
      </div>
    </details>
  );
}
