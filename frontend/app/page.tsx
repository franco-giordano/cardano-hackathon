"use client";

import Image from "next/image";
import Link from "next/link";

import { BarraMeta, Sello } from "@/components/barras";
import { useCampanasEnRed } from "@/components/adelanto-en-red";
import { Encabezado, Pagina } from "@/components/encabezado";
import { mostrarAda, type CampanaEnRed } from "@/lib/adelanto-live";
import { ESTILO_TITULO } from "@/lib/estilos";
import { porcentaje } from "@/lib/formato";

function Tarjeta({ campana, primera }: { campana: CampanaEnRed; primera: boolean }) {
  const avance = Number(BigInt(campana.recaudado) * 100n / BigInt(campana.meta));
  return (
    <Link
      href={`/campana/${campana.id}`}
      className="flex flex-col border border-primary-container bg-surface-container-lowest transition-colors hover:bg-surface-container-low"
    >
      {campana.foto && (
        <div className="aspect-[3/2] w-full overflow-hidden border-b border-primary-container">
          <Image
            src={campana.foto}
            alt={campana.fotoAlt}
            width={960}
            height={644}
            sizes="(min-width: 96rem) 26rem, (min-width: 80rem) 23rem, (min-width: 64rem) 31rem, (max-width: 28rem) 100vw, 28rem"
            priority={primera}
            className="h-full w-full object-cover"
          />
        </div>
      )}
      {/* The purpose takes the slack, so the cards of a row end on the same line. */}
      <div className="flex flex-1 flex-col gap-space-sm p-space-md">
        <div className="flex items-baseline justify-between gap-space-sm">
          <h2 className="font-headline-md text-headline-md text-primary">{campana.comercio}</h2>
          <span className="shrink-0 font-label-md text-label-md text-primary-container">{campana.barrio}</span>
        </div>
        <p className="flex-1">{campana.proposito}</p>
        <BarraMeta porcentaje={avance} />
        <div className="flex items-center justify-between font-body-sm text-body-sm text-on-surface-variant">
          <span>{mostrarAda(campana.recaudado)} de {mostrarAda(campana.meta)}</span>
          <span>{avance} %</span>
        </div>
        <div className="mt-space-xs flex items-center justify-between gap-space-sm border-t border-primary-container pt-space-sm">
          <span className="font-headline-md text-headline-md text-stamp-red">
            {porcentaje(BigInt(campana.tasaBps))} % más
          </span>
          <Sello>{campana.aporteDisponible ? "Abierta" : "Cerrada"}</Sello>
        </div>
      </div>
    </Link>
  );
}

export default function Explorar() {
  const { datos, cargando, error, actualizar } = useCampanasEnRed();
  const campanas = datos?.campanas.filter((c) => c.estado === "fundraising");
  return (
    <>
      <Encabezado />
      <Pagina ancho="ancha">
        <section className="flex flex-col gap-space-sm">
          <h1 className={ESTILO_TITULO}>Comercios de tu barrio</h1>
          <p className="text-on-surface-variant">Comprá créditos hoy y llevate más en los comercios del barrio.</p>
          {datos && <p className="font-label-md text-primary-container">{datos.red.nombre}</p>}
        </section>
        <section aria-label="Campañas abiertas" className="grid grid-cols-1 gap-gutter lg:grid-cols-2 xl:grid-cols-3">
          {cargando && <p role="status" className="col-span-full">Cargando campañas…</p>}
          {error && <p role="alert" className="col-span-full">{error} <button type="button" className="underline" onClick={actualizar}>Reintentar</button></p>}
          {campanas?.length === 0 && <p className="col-span-full">No hay campañas abiertas en esta red.</p>}
          {campanas?.map((campana, i) => <Tarjeta key={campana.id} campana={campana} primera={i === 0} />)}
        </section>
      </Pagina>
    </>
  );
}
