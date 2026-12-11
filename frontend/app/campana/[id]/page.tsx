import type { Metadata } from "next";
import Image from "next/image";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { bonusBps } from "cardano-hackathon-off-chain/math";

import { BarraMeta, Sello } from "@/components/barras";
import { Encabezado, Pagina, Pie } from "@/components/encabezado";
import { Icono } from "@/components/icono";
import { Chequeos, InsigniaNivel } from "@/components/reputacion";
import { ValeCompra } from "@/components/vale-compra";
import {
  buscarCampana,
  CAMPANAS,
  describirEntregas,
  entregasHechas,
  porcentajeRecaudado,
} from "@/lib/campanas";
import { pesos, porcentaje } from "@/lib/formato";
import { EXTRA_MINIMO_BPS, nivelDe } from "@/lib/reputacion";

const PASOS = [
  "Comprás créditos hoy",
  "Al llegar a la meta, el comercio recibe la plata",
  "Tus créditos te llegan de a poco y los gastás cuando quieras",
];

const SELLOS = {
  juntando: "Abierta",
  activa: "Meta cumplida",
  fallida: "No llegó a la meta",
} as const;

export function generateStaticParams() {
  return CAMPANAS.map((campana) => ({ id: campana.id }));
}

export async function generateMetadata({
  params,
}: PageProps<"/campana/[id]">): Promise<Metadata> {
  const campana = buscarCampana((await params).id);
  return campana ? { title: campana.comercio, description: campana.proposito } : {};
}

// The header and footer are the same for every campaign and render at once;
// the campaign itself depends on the address, so it streams in behind them.
export default function PaginaCampana({ params }: PageProps<"/campana/[id]">) {
  return (
    <>
      <Encabezado />
      <Suspense
        fallback={
          <Pagina>
            <p className="text-on-surface-variant">Cargando la campaña…</p>
          </Pagina>
        }
      >
        {params.then(({ id }) => (
          <Contenido id={id} />
        ))}
      </Suspense>
      <Pie />
    </>
  );
}

function Contenido({ id }: { id: string }) {
  const campana = buscarCampana(id);
  if (!campana) notFound();

  const avance = porcentajeRecaudado(campana);
  const nivel = nivelDe(campana.verificaciones);

  return (
    <Pagina>
      <section className="flex flex-col gap-space-md">
        {campana.foto && (
          <div className="border border-primary-container bg-surface-container-lowest p-space-xs">
            <Image
              src={campana.foto}
              alt={campana.fotoAlt}
              width={960}
              height={644}
              sizes="(max-width: 28rem) 100vw, 28rem"
              priority
              className="block h-56 w-full object-cover"
            />
          </div>
        )}
        <div className="flex flex-col gap-space-xs">
          <h1 className="font-headline-lg text-headline-lg text-primary">{campana.comercio}</h1>
          <p className="font-body-sm text-body-sm text-on-surface-variant">
            {campana.barrio}, Buenos Aires
          </p>
          <InsigniaNivel nivel={nivel} />
          <p className="mt-space-xs font-body-lg text-body-lg">{campana.proposito}</p>
        </div>
      </section>

      <section className="flex flex-col gap-space-sm border border-primary-container bg-surface-container-lowest p-space-md">
        <div className="flex items-baseline justify-between gap-space-sm">
          <span className="font-headline-sm text-headline-sm text-primary tabular-nums">
            {pesos(campana.recaudado)} de {pesos(campana.meta)}
          </span>
          <span className="font-label-md text-label-md text-primary-container tabular-nums">
            {avance} %
          </span>
        </div>
        <BarraMeta porcentaje={avance} />
        <div className="flex items-center justify-between pt-space-xs font-body-sm text-body-sm text-on-surface-variant">
          {campana.estado === "juntando" ? (
            <span>
              {campana.diasRestantes === 1
                ? "Falta 1 día"
                : `Faltan ${campana.diasRestantes} días`}
            </span>
          ) : (
            <Sello>{SELLOS[campana.estado]}</Sello>
          )}
          <span>{campana.compradores} vecinos ya compraron</span>
        </div>
      </section>

      {campana.estado === "juntando" && (
        <ValeCompra
          comercio={campana.comercio}
          tasa={campana.tasa}
          entregas={campana.entregas}
        />
      )}

      {campana.estado !== "fallida" && (
        <section className="flex flex-col gap-space-sm border border-primary-container bg-surface-container-lowest p-space-md">
          <h2 className="border-b border-primary-container pb-space-xs font-headline-sm text-headline-sm text-primary">
            Cómo te llegan los créditos
          </h2>
          <p>
            Desde que se cumple la meta, en {describirEntregas(campana.entregas)}. La
            primera te llega ese mismo día.
          </p>
          {campana.estado === "activa" && (
            <p className="font-body-sm text-body-sm text-on-surface-variant tabular-nums">
              Ya van {entregasHechas(campana)} de {campana.entregas.cantidad}.
            </p>
          )}
        </section>
      )}

      <section className="flex flex-col gap-space-md border-2 border-stamp-green bg-surface-container-lowest p-space-md">
        <div className="flex items-center gap-space-sm text-stamp-green">
          <Icono nombre="protegido" />
          <h2 className="font-headline-sm text-headline-sm">
            Tu plata está protegida hasta la meta
          </h2>
        </div>
        <p className="font-body-sm text-body-sm">
          Si no se llega a la meta, recuperás todo lo que pusiste.
        </p>
        <p className="border-t border-outline-variant pt-space-sm font-body-sm text-body-sm text-on-surface-variant">
          Cuando se llega, el comercio recibe la plata de una vez y ya no hay
          devolución. Por eso mostramos todo lo que sabemos de cada comercio.
        </p>
      </section>

      <section className="flex flex-col gap-space-md border border-primary-container bg-surface-container-lowest p-space-md">
        <div className="flex items-baseline justify-between gap-space-sm border-b border-primary-container pb-space-xs">
          <h2 className="font-headline-sm text-headline-sm text-primary">
            Qué sabemos del comercio
          </h2>
          <InsigniaNivel nivel={nivel} />
        </div>
        {campana.resenas && (
          <p className="tabular-nums">
            {campana.resenas.estrellas} estrellas en Google, con {campana.resenas.cantidad}{" "}
            reseñas
          </p>
        )}
        <Chequeos hechas={campana.verificaciones} />
        <p className="font-body-sm text-body-sm text-on-surface-variant tabular-nums">
          Cuanto menos se sabe de un comercio, más extra tiene que dar. A este le
          toca dar al menos {porcentaje(EXTRA_MINIMO_BPS[nivel])} % y da{" "}
          {porcentaje(bonusBps(campana.tasa))} %.
        </p>
      </section>

      <section className="flex flex-col gap-space-sm border border-primary-container bg-surface-container-lowest p-space-md">
        <h2 className="border-b border-primary-container pb-space-xs font-headline-sm text-headline-sm text-primary">
          Cómo funciona
        </h2>
        <ol className="flex flex-col divide-y divide-primary-container">
          {PASOS.map((paso, i) => (
            <li key={paso} className="flex items-baseline gap-space-md py-space-sm last:pb-0">
              <span className="font-headline-sm text-headline-sm text-primary tabular-nums">
                {i + 1}.
              </span>
              <span>{paso}</span>
            </li>
          ))}
        </ol>
      </section>
    </Pagina>
  );
}
