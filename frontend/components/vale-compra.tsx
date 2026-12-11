"use client";

import { useState } from "react";
import { bonusBps, creditsFor, type Rate } from "cardano-hackathon-off-chain/math";

import { describirEntregas, type Entregas } from "@/lib/campanas";
import { leerMonto, miles, pesos, porcentaje } from "@/lib/formato";
import { useBilletera } from "./billetera-contexto";

const MONTOS_RAPIDOS = [5_000n, 10_000n, 20_000n];

/**
 * The purchase voucher, on the yellow duplicate sheet: type what you put in,
 * read what you get and how it reaches you. The numbers come from the
 * arithmetic the contract checks.
 */
export function ValeCompra({
  comercio,
  tasa,
  entregas,
}: {
  comercio: string;
  tasa: Rate;
  entregas: Entregas;
}) {
  const [monto, setMonto] = useState(10_000n);
  const [aviso, setAviso] = useState<string | null>(null);
  const { estado } = useBilletera();
  const creditos = creditsFor(monto, tasa);

  function comprar() {
    if (monto <= 0n) {
      setAviso("Escribí cuánto querés poner.");
      return;
    }
    if (estado.paso !== "conectada") {
      setAviso("Conectá tu billetera para comprar. El botón está arriba a la derecha.");
      return;
    }
    // The buy transaction lands here once the campaign contract is deployed
    // (the "Comprar" builder of the off-chain library).
    setAviso(
      `Todavía no se puede comprar en ${comercio}: la campaña se está publicando en la red de prueba.`,
    );
  }

  return (
    <section
      aria-label="Comprar créditos"
      className="torn-edge-bottom mb-2 flex flex-col gap-space-md border-x border-t border-on-secondary-fixed bg-secondary-container p-space-lg"
    >
      <div className="flex flex-col gap-space-sm">
        <label
          htmlFor="monto"
          className="font-label-lg text-label-lg text-on-secondary-fixed"
        >
          Ponés
        </label>
        <div className="relative flex items-center">
          <span className="pointer-events-none absolute left-space-md font-headline-md text-headline-md text-on-secondary-fixed">
            $
          </span>
          <input
            id="monto"
            inputMode="numeric"
            autoComplete="off"
            value={miles(monto)}
            onChange={(e) => {
              setMonto(leerMonto(e.target.value));
              setAviso(null);
            }}
            className="min-h-[48px] w-full border border-primary-container bg-surface pr-space-md pl-8 font-headline-md text-headline-md text-primary tabular-nums"
          />
        </div>
        <div className="grid grid-cols-3 gap-space-sm pt-space-xs">
          {MONTOS_RAPIDOS.map((rapido) => (
            <button
              key={rapido.toString()}
              type="button"
              aria-pressed={monto === rapido}
              onClick={() => {
                setMonto(rapido);
                setAviso(null);
              }}
              className={`min-h-[48px] border-2 border-primary-container font-label-md text-label-md tabular-nums transition-colors ${
                monto === rapido
                  ? "bg-primary-container text-on-primary"
                  : "bg-surface text-primary-container hover:bg-primary-container hover:text-on-primary"
              }`}
            >
              {pesos(rapido)}
            </button>
          ))}
        </div>
      </div>

      <div
        aria-live="polite"
        className="flex flex-col gap-space-xs border-t border-dashed border-on-secondary-fixed pt-space-md"
      >
        <span className="font-label-lg text-label-lg text-on-secondary-fixed">Recibís</span>
        <span className="font-display-lg text-display-lg text-stamp-red tabular-nums">
          {pesos(creditos)}
        </span>
        <p className="font-body-sm text-body-sm text-on-secondary-fixed">
          en créditos para gastar en el local, un {porcentaje(bonusBps(tasa))} % más
          por pagar antes
        </p>
        <p className="font-body-sm text-body-sm text-on-secondary-fixed tabular-nums">
          Te llegan en {describirEntregas(entregas)}: unos{" "}
          {pesos(creditos / BigInt(entregas.cantidad))} cada vez.
        </p>
      </div>

      <button
        type="button"
        onClick={comprar}
        className="mt-space-xs min-h-[48px] w-full border-2 border-primary-container bg-primary-container font-label-lg text-label-lg text-on-primary transition-colors hover:border-primary hover:bg-primary"
      >
        Comprar créditos
      </button>
      {aviso && (
        <p role="status" className="font-body-sm text-body-sm font-semibold text-primary">
          {aviso}
        </p>
      )}
    </section>
  );
}
