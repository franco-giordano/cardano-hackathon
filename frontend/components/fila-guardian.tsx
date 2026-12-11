"use client";

import { useState } from "react";

import { ESTILO_BOTON } from "@/lib/estilos";
import { BotonAccion } from "./accion";

/**
 * An active campaign the guardian can freeze. Freezing cannot be undone, so
 * the button opens a confirmation under the row first.
 */
export function FilaGuardian({
  comercio,
  barrio,
  detalle,
}: {
  comercio: string;
  barrio: string;
  detalle: string;
}) {
  const [confirmando, setConfirmando] = useState(false);

  return (
    <>
      <article className="flex flex-col gap-space-sm border border-primary-container bg-surface-container-lowest p-space-md">
        <div className="flex items-start justify-between gap-space-sm">
          <div className="flex flex-col">
            <h2 className="font-headline-sm text-headline-sm text-primary">{comercio}</h2>
            <span className="font-body-sm text-body-sm text-on-surface-variant">{barrio}</span>
          </div>
          <button
            type="button"
            aria-expanded={confirmando}
            onClick={() => setConfirmando(true)}
            className={`${ESTILO_BOTON["peligro-contorno"]} shrink-0`}
          >
            Congelar
          </button>
        </div>
        <p className="text-primary tabular-nums">{detalle}</p>
      </article>

      {confirmando && (
        <section
          role="group"
          aria-label={`Confirmar el congelamiento de ${comercio}`}
          className="flex flex-col gap-space-sm border-2 border-primary-container bg-surface-container-lowest p-space-md"
        >
          <h3 className="font-headline-sm text-headline-sm text-primary">
            ¿Congelar la campaña de {comercio}?
          </h3>
          <p className="text-on-surface-variant">
            No se puede deshacer. El comercio deja de cobrar y sus clientes pueden
            recuperar su parte.
          </p>
          <BotonAccion verbo="congelar la campaña" variante="peligro">
            Sí, congelar
          </BotonAccion>
          <button
            type="button"
            onClick={() => setConfirmando(false)}
            className="min-h-[48px] font-label-lg text-label-lg text-primary-container"
          >
            Cancelar
          </button>
        </section>
      )}
    </>
  );
}
