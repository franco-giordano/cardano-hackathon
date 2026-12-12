"use client";

import { useState } from "react";
import Link from "next/link";

import { EstadoTransaccion, useCampanasEnRed, useTransaccion } from "@/components/adelanto-en-red";
import { useBilletera } from "@/components/billetera-contexto";
import { Encabezado, Pagina } from "@/components/encabezado";
import { scheduleEnd, scheduleStart } from "cardano-hackathon-off-chain/math";
import {
  finDelDia, habilitados, mostrarAda, mostrarCreditos, mostrarDia, sumarRecibos, type CampanaEnRed,
} from "@/lib/adelanto-live";
import { ESTILO_BOTON, ESTILO_GRILLA, ESTILO_TITULO } from "@/lib/estilos";

// A summary reads in two places, cut and never rounded up. The exact amounts
// are where they are spent, in the redemption.
const DECIMALES = 2;

/**
 * What a wallet holds in one campaign, in a few lines however many times it
 * contributed: the receipts add up. The chain still delivers one receipt per
 * transaction, so claiming what several of them have ready asks for one
 * signature each, one after the other.
 */
function Tenencia({ campana, actualizar }: { campana: CampanaEnRed; actualizar: () => void }) {
  const cobro = useTransaccion(actualizar);
  const [avance, setAvance] = useState<string>();
  const { recibos } = campana;
  const listos = recibos.filter((recibo) => BigInt(recibo.disponibles) > 0n);
  const disponibles = sumarRecibos(recibos, "disponibles");
  // What the day ends with: the schedule may unlock more before midnight than
  // a delivery would bring right now.
  const alFinalDeHoy = habilitados(
    recibos.map((recibo) => recibo.creditos), campana.liberacion, finDelDia(campana.ahora),
  ) - sumarRecibos(recibos, "recibidos");
  const termina = scheduleEnd(campana.liberacion);

  async function recibir() {
    // The receipts not delivered yet keep their reference while the others
    // are, so the list taken here stays good until the end.
    for (const [i, recibo] of listos.entries()) {
      setAvance(listos.length > 1 ? `Aporte ${i + 1} de ${listos.length}.` : undefined);
      if (!await cobro.iniciar(campana.id, "deliver", { receipt: recibo.ref })) break;
    }
    setAvance(undefined);
  }

  return (
    <section className="flex flex-col gap-space-sm border border-primary-container bg-surface-container-lowest p-space-md">
      <Link href={`/campana/${campana.id}`} className="font-headline-sm text-headline-sm text-primary">
        {campana.comercio}
      </Link>
      <p><strong>{mostrarCreditos(campana.saldo, DECIMALES)} créditos</strong> para usar hoy</p>
      {recibos.length > 0 && (
        <div className="flex flex-col gap-space-xs border-t border-outline-variant pt-space-sm">
          <p>
            Aportaste {mostrarAda(sumarRecibos(recibos, "principal"), DECIMALES)}
            {recibos.length > 1 && ` en ${recibos.length} aportes`}.
          </p>
          <p>{mostrarCreditos(sumarRecibos(recibos, "pendientes"), DECIMALES)} créditos por entregar.</p>
          {campana.liquidada === null ? (
            <p>
              Empezás a recibirlos cuando la campaña se liquide: como muy pronto,
              el {mostrarDia(scheduleStart(campana.liberacion))}.
            </p>
          ) : campana.ahora < termina && (
            <>
              {alFinalDeHoy > disponibles && (
                <p>Al final de hoy vas a poder recibir {mostrarCreditos(alFinalDeHoy, DECIMALES)} créditos.</p>
              )}
              <p>Terminan de habilitarse el {mostrarDia(termina)}.</p>
            </>
          )}
        </div>
      )}
      {listos.length > 0 && (
        <>
          <button type="button" className={ESTILO_BOTON.secundario} disabled={cobro.ocupado || !!avance}
            onClick={recibir}>
            Recibir {mostrarCreditos(disponibles, DECIMALES)} créditos
          </button>
          {listos.length > 1 && (
            <p className="font-body-sm text-body-sm text-on-surface-variant">
              Tu billetera te va a pedir {listos.length} firmas, una por cada aporte.
            </p>
          )}
        </>
      )}
      {BigInt(campana.saldo) > 0n && (
        <Link href={`/canjear/${campana.id}`} className={ESTILO_BOTON.primario}>Canjear créditos</Link>
      )}
      {avance && <p role="status" className="font-body-sm text-body-sm text-primary">{avance}</p>}
      <EstadoTransaccion aviso={cobro.aviso} hash={cobro.hash} />
    </section>
  );
}

export default function MisCreditos() {
  const { estado } = useBilletera();
  const { datos, error, cargando, actualizar } = useCampanasEnRed(undefined, true);
  const tenencias = datos?.campanas.filter((campana) => campana.recibos.length > 0 || BigInt(campana.saldo) > 0n);
  return (
    <>
      <Encabezado />
      <Pagina ancho="ancha">
        <h1 className={ESTILO_TITULO}>Mis créditos</h1>
        {estado.paso === "conectada" ? (
          <>
            {cargando && <p role="status">Consultando tus créditos…</p>}
            {error && <p role="alert">{error}</p>}
            {tenencias?.length === 0 && <p>Todavía no tenés aportes ni créditos en esta red.</p>}
            {!!tenencias?.length && (
              <div className={ESTILO_GRILLA}>
                {tenencias.map((campana) => <Tenencia key={campana.id} campana={campana} actualizar={actualizar} />)}
              </div>
            )}
            <button type="button" className={`${ESTILO_BOTON.secundario} lg:self-start`} onClick={actualizar}>Actualizar créditos</button>
          </>
        ) : <p>Conectá tu billetera para ver tus aportes y créditos.</p>}
      </Pagina>
    </>
  );
}
