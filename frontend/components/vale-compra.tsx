"use client";

import { useState } from "react";
import { installmentSchedule } from "cardano-hackathon-off-chain/math";

import {
  adaEntera, entregasPorSegundos, leerUnidades, mostrarAda, mostrarCreditos, mostrarFecha, type CampanaEnRed,
} from "@/lib/adelanto-live";
import { porcentaje } from "@/lib/formato";
import { EstadoTransaccion, useTransaccion } from "./adelanto-en-red";
import { Cronograma, FECHAS_ESTIMADAS } from "./cronograma";

const MONTOS_RAPIDOS = [5n, 10n, 20n];

/**
 * The purchase voucher, on the yellow duplicate sheet: type what you put in,
 * read what you get and how it reaches you. The numbers come from the
 * arithmetic the contract checks.
 */
export function ValeCompra({ campana, actualizar }: { campana: CampanaEnRed; actualizar: () => void }) {
  const [monto, setMonto] = useState("10");
  const compra = useTransaccion(actualizar);
  const principal = leerUnidades(monto);
  const extra = BigInt(campana.tasaBps);
  // The campaign cannot settle before it closes, so these are the earliest
  // dates the deliveries can have.
  const entregas = installmentSchedule(principal, {
    bonusBps: extra,
    installments: campana.cantidadEntregas,
    intervalMs: campana.intervaloMs,
    firstDelayMs: campana.demoraInicialMs,
  }, campana.cierre);
  const creditos = entregas.at(-1)!.cumulative;

  function comprar() {
    if (principal > 0n) void compra.iniciar(campana.id, "contribute", { amount: principal.toString() });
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
            ADA
          </span>
          <input
            id="monto"
            inputMode="decimal"
            autoComplete="off"
            value={monto}
            disabled={compra.ocupado}
            onChange={(e) => setMonto(e.target.value)}
            className="min-h-[48px] w-full border border-primary-container bg-surface pr-space-md pl-20 font-headline-md text-headline-md text-primary tabular-nums"
          />
        </div>
        <div className="grid grid-cols-3 gap-space-sm pt-space-xs">
          {MONTOS_RAPIDOS.map((rapido) => (
            <button
              key={rapido.toString()}
              type="button"
              aria-pressed={principal === adaEntera(rapido)}
              disabled={compra.ocupado}
              onClick={() => setMonto(rapido.toString())}
              className={`min-h-[48px] border-2 border-primary-container font-label-md text-label-md tabular-nums transition-colors ${
                principal === adaEntera(rapido)
                  ? "bg-primary-container text-on-primary"
                  : "bg-surface text-primary-container hover:bg-primary-container hover:text-on-primary"
              }`}
            >
              {mostrarAda(adaEntera(rapido))}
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
          {mostrarCreditos(creditos)}
        </span>
        <p className="font-body-sm text-body-sm text-on-secondary-fixed">
          en créditos para gastar en el local, un {porcentaje(extra)} % más
          por pagar antes
        </p>
      </div>

      {/* Outside the live region: a screen reader hears the total on every
          keystroke, not the whole list. */}
      <div className="flex flex-col gap-space-xs text-on-secondary-fixed">
        <span className="font-label-lg text-label-lg">
          {entregas.length === 1 ? "Te llegan en una entrega" : `Te llegan en ${entregas.length} entregas`}
        </span>
        <Cronograma entregas={entregas.map(({ at, credits }) => ({
          clave: at, cuando: mostrarFecha(at, entregasPorSegundos(campana)), creditos: credits,
        }))} />
        <p className="font-body-sm text-body-sm">{FECHAS_ESTIMADAS}</p>
        <p className="font-body-sm text-body-sm">
          La compra incluye {mostrarAda(campana.depositoRecibo)} de depósito por el recibo, más la comisión de red.
          Recuperás el depósito al recibir la última entrega o si la plataforma cancela la campaña.
        </p>
      </div>

      <button
        type="button"
        onClick={comprar}
        disabled={principal === 0n || compra.ocupado}
        className="mt-space-xs min-h-[48px] w-full border-2 border-primary-container bg-primary-container font-label-lg text-label-lg text-on-primary transition-colors hover:border-primary hover:bg-primary disabled:opacity-50"
      >
        Comprar créditos
      </button>
      <EstadoTransaccion aviso={compra.aviso} hash={compra.hash} />
    </section>
  );
}
