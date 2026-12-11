"use client";

import { useState } from "react";

import { ESTILO_BOTON } from "@/lib/estilos";
import { useBilletera } from "./billetera-contexto";

/**
 * A button that sends a transaction. Until the campaign contract is deployed
 * it only explains why nothing happens: connect a wallet first, then that the
 * action is not live yet. Each use becomes a call to the matching builder of
 * the off-chain library.
 *
 * `verbo` completes "Conectá tu billetera para …", e.g. "cobrar".
 */
export function BotonAccion({
  children,
  verbo,
  variante = "primario",
  ancho = true,
  validar,
}: {
  children: React.ReactNode;
  verbo: string;
  variante?: keyof typeof ESTILO_BOTON;
  /** Stretch to the full width of the container. */
  ancho?: boolean;
  /** Returns what is wrong with the form, or null when it can be sent. */
  validar?: () => string | null;
}) {
  const { estado } = useBilletera();
  const [aviso, setAviso] = useState<string | null>(null);

  function enviar() {
    const problema = validar?.() ?? null;
    if (problema !== null) {
      setAviso(problema);
    } else if (estado.paso !== "conectada") {
      setAviso(`Conectá tu billetera para ${verbo}. El botón está arriba a la derecha.`);
    } else {
      setAviso(
        `Todavía no se puede ${verbo}: el contrato se está publicando en la red de prueba.`,
      );
    }
  }

  return (
    <div className={`flex flex-col gap-space-sm ${ancho ? "w-full" : ""}`}>
      <button
        type="button"
        onClick={enviar}
        className={`${ESTILO_BOTON[variante]} ${ancho && variante !== "peligro-texto" ? "w-full" : ""}`}
      >
        {children}
      </button>
      {aviso && (
        <p role="status" className="font-body-sm text-body-sm font-semibold text-primary">
          {aviso}
        </p>
      )}
    </div>
  );
}
