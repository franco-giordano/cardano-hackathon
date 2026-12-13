"use client";

import { useRef, useState, type FormEvent } from "react";

import { BUTTON_STYLE } from "@/lib/styles";
import { MAX_CAMPAIGN_IMAGES, type CampaignEdit, type EditChallenge } from "@/lib/campaign-media";
import type { ChainCampaign } from "@/lib/adelanto-live";
import { photoDigest, PhotoFields, photoSelectionError, sendPhotoEdit, type PhotoSelection } from "./campaign-photo-fields";
import { useWallet, walletAddresses, type Connection } from "./wallet-context";

const route = "/api/adelanto/media";
const inputStyle = "w-full border border-primary-container bg-surface px-space-sm py-space-xs";

type MerchantWallet = { address: string; wallet: Connection["wallet"] };

async function editCampaign(id: string, { address, wallet }: MerchantWallet, edit: CampaignEdit, file?: File) {
  const current = await walletAddresses(wallet);
  if (current.address !== address && !current.addresses.includes(address)) {
    throw new Error("Cambiaste de cuenta. Volvé a conectar tu billetera.");
  }
  const input = { id, address, edit };
  const response = await fetch(route, { method: "POST", body: JSON.stringify(input), headers: { "Content-Type": "application/json" } });
  const challenge = await response.json().catch(() => null);
  if (!response.ok) throw new Error(challenge?.error ?? "No se pudo preparar la edición.");
  const { revision, expires, message }: EditChallenge = challenge;
  const proof = await wallet.signData(message, address);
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
  const connection = { wallet: state.connection.wallet, address: campaign.merchantAddress };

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
