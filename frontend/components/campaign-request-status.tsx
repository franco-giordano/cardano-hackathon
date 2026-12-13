"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { adelantoApi } from "@/lib/adelanto-live";
import type { CampaignRequestStatus } from "@/lib/campaign-request";
import { BUTTON_STYLE, CARD_STYLE, LINK_STYLE } from "@/lib/styles";
import { TransactionStatus, useTransaction } from "./chain-hooks";

const messages: Record<CampaignRequestStatus["status"], string> = {
  pending: "Tu campaña está pendiente de aprobación. Guardá este enlace para volver a consultar su estado.",
  approved: "Adelanto aprobó la campaña. Firmá la apertura con la billetera con la que enviaste la solicitud.",
  expired: "La firma de apertura venció. Pedile a Adelanto que renueve la aprobación.",
  submitting: "El envío de la apertura está en curso. Podés reintentar para recuperar el envío.",
  submitted: "La apertura se envió a Cardano. La confirmación está pendiente.",
  published: "La campaña ya está publicada. Podés cambiar sus fotos desde su presentación.",
  failed: "Cardano rechazó la apertura. Compartí el identificador de la solicitud con Adelanto.",
};

export function OpeningStatus({ id }: { id: string }) {
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{ data: CampaignRequestStatus } | { error: string }>();
  const refresh = () => setRevision(value => value + 1);
  const opening = useTransaction(refresh);
  useEffect(() => {
    const controller = new AbortController();
    adelantoApi<CampaignRequestStatus>(`?opening=${encodeURIComponent(id)}`, undefined, controller.signal)
      .then(data => setResult({ data }))
      .catch(error => {
        if (!controller.signal.aborted) setResult({ error: error.message });
      });
    return () => controller.abort();
  }, [id, revision]);

  const data = result && "data" in result ? result.data : undefined;
  return (
    <section className={`${CARD_STYLE} max-w-xl animate-rise items-start`}>
      <div aria-live="polite">
        {data && <h2 className="font-headline-md text-headline-md text-on-surface">{data.shop}</h2>}
        <p>{data ? messages[data.status] : result && "error" in result ? result.error : "Consultando solicitud…"}</p>
      </div>
      <p className="font-body-sm text-body-sm break-all text-on-surface-variant">Solicitud {id}</p>
      {data?.signing && (
        <button type="button" className={BUTTON_STYLE.primary} disabled={opening.busy} aria-busy={opening.busy}
          onClick={() => void opening.accept(data.signing!)}>
          Firmar y publicar
        </button>
      )}
      {data?.status === "submitting" && (
        <button type="button" className={BUTTON_STYLE.primary} disabled={opening.busy} aria-busy={opening.busy}
          onClick={() => void opening.resume(data.draft!)}>
          Reintentar envío
        </button>
      )}
      <TransactionStatus notice={opening.notice} hash={opening.hash ?? data?.hash} />
      {data?.status === "published" ? (
        <Link className={BUTTON_STYLE.primary} href={`/campana/${id}`}>Ver campaña</Link>
      ) : (
        <button type="button" className={BUTTON_STYLE.secondary} onClick={refresh} disabled={opening.busy}>
          Actualizar estado
        </button>
      )}
      <Link href="/comercio/crear" className={LINK_STYLE}>Crear otra campaña</Link>
    </section>
  );
}
