"use client";

import Link from "next/link";

import {
  combinarEntregas, creditosEnElTiempo, entregasPorSegundos, mostrarAda, mostrarCreditos,
  type CampanaEnRed, type ReciboEnRed,
} from "@/lib/adelanto-live";
import { ESTILO_BOTON } from "@/lib/estilos";
import { useBilletera } from "./billetera-contexto";
import { Cronograma, FECHAS_ESTIMADAS } from "./cronograma";
import { GraficoCreditos } from "./grafico-creditos";

// The amounts here are a summary: two places, cut and never rounded up, so
// the sheet does not show more than the wallet has. Mis créditos, where each
// receipt is claimed, shows them whole.
const DECIMALES = 2;

function sumar(recibos: ReciboEnRed[], campo: "principal" | "creditos" | "recibidos" | "disponibles"): bigint {
  return recibos.reduce((total, recibo) => total + BigInt(recibo[campo]), 0n);
}

function Dato({ nombre, children }: { nombre: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col justify-end">
      <dt className="font-body-sm text-body-sm text-on-surface-variant">{nombre}</dt>
      <dd className="font-headline-sm text-headline-sm text-primary">{children}</dd>
    </div>
  );
}

function Aportes({ campana }: { campana: CampanaEnRed }) {
  const { recibos } = campana;
  if (recibos.length === 0) {
    // A receipt leaves the chain with its last delivery, so having none does
    // not mean the wallet never contributed.
    return (
      <>
        <p>Esta billetera no tiene aportes con entregas pendientes en esta campaña.</p>
        {BigInt(campana.saldo) > 0n && (
          <p>
            Tenés {mostrarCreditos(campana.saldo, DECIMALES)} créditos de este comercio.{" "}
            <Link href="/mis-creditos" className="underline">Ver mis créditos</Link>
          </p>
        )}
      </>
    );
  }
  const disponibles = sumar(recibos, "disponibles");
  // Every contribution to a campaign follows the same dates, so the wallet
  // sees one schedule: what arrives each time, whichever receipt it is from.
  const entregas = combinarEntregas(recibos);
  const enElTiempo = creditosEnElTiempo(entregas);
  return (
    <>
      <dl className="grid grid-cols-3 gap-space-sm">
        <Dato nombre="Aportaste">{mostrarAda(sumar(recibos, "principal"), DECIMALES)}</Dato>
        <Dato nombre="Créditos totales">{mostrarCreditos(sumar(recibos, "creditos"), DECIMALES)}</Dato>
        <Dato nombre="Ya recibiste">{mostrarCreditos(sumar(recibos, "recibidos"), DECIMALES)}</Dato>
      </dl>
      {/* A single delivery makes a single step: the list says it better. */}
      {enElTiempo && enElTiempo.tramos.at(-1)!.creditos > 0n && (
        <GraficoCreditos creditos={enElTiempo} ahora={campana.ahora} />
      )}
      <div className="flex flex-col gap-space-xs">
        <h3 className="font-label-md text-label-md text-primary-container">Entregas</h3>
        {/* Where the sheet is wide, the list runs down two columns. */}
        <Cronograma entregas={entregas} conSegundos={entregasPorSegundos(campana)} decimales={DECIMALES}
          className="@md:columns-2 @md:gap-x-space-xl" />
      </div>
      {campana.liquidada === null && <p className="font-body-sm text-body-sm">{FECHAS_ESTIMADAS}</p>}
      {disponibles > 0n && (
        <Link href="/mis-creditos" className={`${ESTILO_BOTON.secundario} text-center @md:self-start`}>
          Recibir {mostrarCreditos(disponibles, DECIMALES)} créditos en Mis créditos
        </Link>
      )}
    </>
  );
}

/**
 * What the connected wallet put into a campaign and when each delivery
 * reaches it. `campana` is the answer asked with the wallet: undefined while
 * it loads, and `error` when it failed. Its contents lay themselves out by
 * the width the sheet gets, not the screen's; `className` places the sheet.
 */
export function TuAporte({ campana, error, className = "" }: {
  campana?: CampanaEnRed;
  error?: string;
  className?: string;
}) {
  const { estado, reconectando } = useBilletera();
  return (
    <section className={`@container flex flex-col gap-space-sm border border-primary-container bg-surface-container-lowest p-space-md ${className}`}>
      <h2 className="font-headline-sm text-headline-sm text-primary">Tu aporte</h2>
      {estado.paso !== "conectada" ? (
        reconectando
          ? <p role="status">Buscando tu billetera…</p>
          : <p>Conectá tu billetera para ver cuánto aportaste y cuándo recibís cada entrega.</p>
      ) : error ? <p role="alert">{error}</p>
        : campana ? <Aportes campana={campana} />
        : <p role="status">Buscando tus aportes…</p>}
    </section>
  );
}
