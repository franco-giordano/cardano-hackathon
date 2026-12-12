"use client";

import Link from "next/link";

import {
  creditosPorDia, describirRitmo, FECHAS_ESTIMADAS, mostrarAda, mostrarCreditos, sumarRecibos,
  type CampanaEnRed,
} from "@/lib/adelanto-live";
import { ESTILO_BOTON } from "@/lib/estilos";
import { useBilletera } from "./billetera-contexto";
import { GraficoCreditos } from "./grafico-creditos";

// The amounts here are a summary: two places, cut and never rounded up, so
// the sheet does not show more than the wallet has.
const DECIMALES = 2;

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
    // A vesting output leaves the chain with its last claim, so having none
    // does not mean the wallet never contributed.
    return (
      <>
        <p>Esta billetera no tiene aportes con créditos por retirar en esta campaña.</p>
        {BigInt(campana.saldo) > 0n && (
          <p>
            Tenés {mostrarCreditos(campana.saldo, DECIMALES)} créditos de este comercio.{" "}
            <Link href="/mis-creditos" className="underline">Ver mis créditos</Link>
          </p>
        )}
      </>
    );
  }
  const disponibles = sumarRecibos(recibos, "disponibles");
  // The wallet sees one schedule, by day, whichever contribution the credits
  // come from: every vesting output of a campaign has the same start and end.
  const total = sumarRecibos(recibos, "creditos");
  const dias = creditosPorDia(recibos.map((recibo) => recibo.creditos), campana.liberacion);
  return (
    <>
      <dl className="grid grid-cols-3 gap-space-sm">
        <Dato nombre="Aportaste">{mostrarAda(sumarRecibos(recibos, "principal"), DECIMALES)}</Dato>
        <Dato nombre="Créditos totales">{mostrarCreditos(total, DECIMALES)}</Dato>
        <Dato nombre="Ya retiraste">{mostrarCreditos(sumarRecibos(recibos, "recibidos"), DECIMALES)}</Dato>
      </dl>
      {/* Missing only for a contribution worth nothing, or a schedule of years. */}
      {dias.length > 0 && total > 0n && <GraficoCreditos dias={dias} ahora={campana.ahora} />}
      {/* The chart has every day. In words, only the pace: a row per day
          would be as long as the schedule. */}
      <p className="tabular-nums">{describirRitmo(total, campana.liberacion, DECIMALES)}</p>
      {campana.liquidada === null && <p className="font-body-sm text-body-sm">{FECHAS_ESTIMADAS}</p>}
      {disponibles > 0n && (
        <Link href="/mis-creditos" className={`${ESTILO_BOTON.secundario} text-center @md:self-start`}>
          Retirar {mostrarCreditos(disponibles, DECIMALES)} créditos en Mis créditos
        </Link>
      )}
    </>
  );
}

/**
 * What the connected wallet put into a campaign and how its credits vest
 * day by day. `campana` is the answer asked with the wallet: undefined while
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
          : <p>Conectá tu billetera para ver cuánto aportaste y cuántos créditos vas a tener cada día.</p>
      ) : error ? <p role="alert">{error}</p>
        : campana ? <Aportes campana={campana} />
        : <p role="status">Buscando tus aportes…</p>}
    </section>
  );
}
