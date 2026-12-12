"use client";

import { Suspense } from "react";
import Image from "next/image";
import { useParams } from "next/navigation";

import { BarraMeta, Sello } from "@/components/barras";
import { EstadoTransaccion, useCampanasEnRed, useTransaccion } from "@/components/adelanto-en-red";
import { Encabezado, Pagina } from "@/components/encabezado";
import { TuAporte } from "@/components/tu-aporte";
import { ValeCompra } from "@/components/vale-compra";
import { duracion, mostrarAda, mostrarFecha, type CampanaEnRed } from "@/lib/adelanto-live";
import { ESTILO_BOTON } from "@/lib/estilos";
import { porcentaje } from "@/lib/formato";

function Contenido({ campana, propia, errorPropio, actualizar }: {
  campana: CampanaEnRed;
  /** The same campaign as the connected wallet sees it, once that loads. */
  propia?: CampanaEnRed;
  errorPropio?: string;
  actualizar: () => void;
}) {
  const avance = Number(BigInt(campana.recaudado) * 100n / BigInt(campana.meta));
  const plazo = mostrarFecha(campana.cierre);
  const durante = duracion(campana.liberacion);
  const cerrada = campana.ahora >= campana.cierre;
  const cierre = useTransaccion(actualizar);

  // One column on a phone, in this order: the shop, the progress, the voucher,
  // your contribution, then how the credits arrive. From `lg` up the two
  // wrappers become the columns: what the campaign is and what you hold in it
  // on the left, what you do about it on the right. Below `lg` they are
  // `contents`, so the sections stack as one list in the order their `order`
  // gives.
  return (
    <div className="flex flex-col gap-space-lg lg:grid lg:grid-cols-[minmax(0,1fr)_26rem] lg:items-start lg:gap-x-space-xl">
      <div className="contents lg:flex lg:flex-col lg:gap-space-lg">
        <section className="flex flex-col gap-space-md">
          {campana.foto && (
            <div className="border border-primary-container bg-surface-container-lowest p-space-xs">
              <Image src={campana.foto} alt={campana.fotoAlt} width={960} height={644}
                sizes="(min-width: 96rem) 50rem, (min-width: 80rem) 42rem, (min-width: 64rem) 34rem, (max-width: 28rem) 100vw, 28rem"
                priority className="block h-56 w-full object-cover lg:aspect-[3/2] lg:h-auto" />
            </div>
          )}
          <div className="flex flex-col gap-space-xs">
            <h1 className="font-headline-lg text-headline-lg text-primary lg:text-display-lg">{campana.comercio}</h1>
            <p className="font-body-sm text-body-sm text-on-surface-variant">{campana.barrio}</p>
            <p className="mt-space-xs font-body-lg text-body-lg">{campana.proposito}</p>
          </div>
        </section>

        {/* On a phone it follows the voucher; from `lg` up it takes the wide
            column, where its chart and its list have room. A cancelled
            campaign burned its receipts when it refunded them. */}
        {campana.estado !== "cancelled" && (
          <TuAporte campana={propia} error={errorPropio} className="order-1 lg:order-none" />
        )}

        <section className="order-last flex flex-col gap-space-sm border border-primary-container bg-surface-container-lowest p-space-md lg:order-none">
          <h2 className="font-headline-sm text-headline-sm text-primary">Cómo te llegan los créditos</h2>
          <p>El comercio cobra al liquidarse la campaña, con una comisión del {porcentaje(BigInt(campana.comisionBps))} %.
            {" "}{durante
              ? `Tus créditos se habilitan de a poco durante ${durante}, desde la liquidación.`
              : "Tus créditos se habilitan el día en que se liquida la campaña."}
            {" "}Los retirás a tu billetera desde Mis créditos, cuando quieras.</p>
          <p>Si la plataforma cancela la campaña antes de liquidarla, recuperás tu aporte y el depósito del recibo.</p>
        </section>
      </div>

      <div className="contents lg:flex lg:flex-col lg:gap-space-lg">
        <section className="flex flex-col gap-space-sm border border-primary-container bg-surface-container-lowest p-space-md">
          <div className="flex flex-wrap items-baseline justify-between gap-space-sm">
            <span className="font-headline-sm text-headline-sm text-primary">
              {mostrarAda(campana.recaudado)} de {mostrarAda(campana.meta)}
            </span>
            <span className="font-label-md text-label-md text-primary-container">{avance} %</span>
          </div>
          <BarraMeta porcentaje={avance} />
          <p>Meta informativa · cierre {plazo}</p>
          {campana.estado === "settled" && <Sello>Liquidada</Sello>}
          {campana.estado === "cancelled" && <Sello>Cancelada con reembolso</Sello>}
        </section>

        {campana.aporteDisponible && <ValeCompra campana={campana} actualizar={actualizar} />}
        {campana.estado === "fundraising" && !campana.aporteDisponible && (
          <section className="flex flex-col gap-space-sm">
            <p>{cerrada ? "La campaña cerró. Ya se puede liquidar." : "La campaña alcanzó el máximo de aportes."}</p>
            {cerrada && (
              <button type="button" className={ESTILO_BOTON.primario} disabled={cierre.ocupado}
                onClick={() => cierre.iniciar(campana.id, "settle")}>
                Liquidar campaña
              </button>
            )}
          </section>
        )}
        <EstadoTransaccion aviso={cierre.aviso} hash={cierre.hash} />
      </div>
    </div>
  );
}

function CampanaDesdeRuta() {
  const { id } = useParams<{ id: string }>();
  const { datos, publica, cargando, error, actualizar } = useCampanasEnRed(id, true);
  // The answer asked with the wallet carries its receipts. Until it arrives,
  // or if it fails, the page shows what it already knows without a wallet.
  const propia = datos?.campanas[0];
  const campana = propia ?? publica?.campanas[0];
  return (
    <>
        {!campana && cargando && <p role="status">Cargando la campaña…</p>}
        {!campana && error && <p role="alert">{error} <button type="button" className="underline" onClick={actualizar}>Reintentar</button></p>}
        {campana && <Contenido campana={campana} propia={propia} errorPropio={error} actualizar={actualizar} />}
    </>
  );
}

export default function PaginaCampana() {
  return (
    <>
      <Encabezado />
      <Pagina ancho="ancha">
        <Suspense fallback={<p role="status">Cargando la campaña…</p>}>
          <CampanaDesdeRuta />
        </Suspense>
      </Pagina>
    </>
  );
}
