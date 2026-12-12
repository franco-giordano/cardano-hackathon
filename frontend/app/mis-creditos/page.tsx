"use client";

import Link from "next/link";

import { EstadoTransaccion, useCampanasEnRed, useTransaccion } from "@/components/adelanto-en-red";
import { useBilletera } from "@/components/billetera-contexto";
import { Encabezado, Pagina } from "@/components/encabezado";
import {
  entregasPorSegundos, mostrarAda, mostrarCreditos, mostrarFecha, type CampanaEnRed, type ReciboEnRed,
} from "@/lib/adelanto-live";
import { ESTILO_BOTON, ESTILO_GRILLA, ESTILO_TITULO } from "@/lib/estilos";

/** The first delivery of a receipt that is not unlocked yet, if any is left. */
function ProximaEntrega({ campana, recibo }: { campana: CampanaEnRed; recibo: ReciboEnRed }) {
  const proxima = recibo.entregas.find((entrega) => entrega.estado === "pendiente");
  if (!proxima) return null;
  return (
    <p>
      Próxima entrega: {mostrarCreditos(proxima.creditos)} créditos el{" "}
      {mostrarFecha(proxima.fecha, entregasPorSegundos(campana))}
      {campana.liquidada === null && " (fecha estimada, desde el cierre de la campaña)"}.
    </p>
  );
}

function Tenencia({ campana, actualizar }: { campana: CampanaEnRed; actualizar: () => void }) {
  const cobro = useTransaccion(actualizar);
  return (
    <section className="flex flex-col gap-space-sm border border-primary-container bg-surface-container-lowest p-space-md">
      <Link href={`/campana/${campana.id}`} className="font-headline-sm text-headline-sm text-primary">
        {campana.comercio}
      </Link>
      <p><strong>{mostrarCreditos(campana.saldo)} créditos</strong> para usar hoy</p>
      {campana.recibos.map((recibo) => (
        <div key={recibo.ref} className="flex flex-col gap-space-xs border-t border-outline-variant py-space-sm">
          <p>Aportaste {mostrarAda(recibo.principal)}.</p>
          <p>{mostrarCreditos(recibo.pendientes)} créditos por entregar.</p>
          <ProximaEntrega campana={campana} recibo={recibo} />
          {BigInt(recibo.disponibles) > 0n && (
            <button type="button" className={ESTILO_BOTON.secundario} disabled={cobro.ocupado}
              onClick={() => cobro.iniciar(campana.id, "deliver", { receipt: recibo.ref })}>
              Recibir {mostrarCreditos(recibo.disponibles)} créditos
            </button>
          )}
        </div>
      ))}
      {BigInt(campana.saldo) > 0n && (
        <Link href={`/canjear/${campana.id}`} className={ESTILO_BOTON.primario}>Canjear créditos</Link>
      )}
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
