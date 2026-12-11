import type { Metadata } from "next";
import Image from "next/image";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { BarraLiberacion, BarraMeta, Sello } from "@/components/barras";
import { Encabezado, Pagina, Pie } from "@/components/encabezado";
import { Icono } from "@/components/icono";
import { ValeCompra } from "@/components/vale-compra";
import { buscarCampana, CAMPANAS, porcentajeRecaudado } from "@/lib/campanas";
import { pesos } from "@/lib/formato";

const PASOS = [
  "Comprás créditos hoy",
  "El comercio recibe la plata mes a mes",
  "Gastás tus créditos cuando quieras",
];

const SELLOS = {
  juntando: "Abierta",
  activa: "Meta cumplida",
  congelada: "Congelada",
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
  const liberado = Math.round((campana.mesesTranscurridos * 100) / campana.mesesLiberacion);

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
        <ValeCompra comercio={campana.comercio} tasa={campana.tasa} />
      )}

      <section className="flex flex-col gap-space-md border-2 border-stamp-green bg-surface-container-lowest p-space-md">
        <div className="flex items-center gap-space-sm text-stamp-green">
          <Icono nombre="protegido" />
          <h2 className="font-headline-sm text-headline-sm">Tu plata está protegida</h2>
        </div>
        <ul className="flex flex-col gap-space-sm font-body-sm text-body-sm">
          <li className="flex items-start gap-space-sm">
            <span aria-hidden className="font-bold text-stamp-green">
              •
            </span>
            <span>Si el comercio cierra, lo que todavía no se le liberó vuelve a vos.</span>
          </li>
          <li className="flex items-start gap-space-sm">
            <span aria-hidden className="font-bold text-stamp-green">
              •
            </span>
            <span>Si no se llega a la meta, recuperás todo lo que pusiste.</span>
          </li>
        </ul>
        <div className="flex flex-col gap-space-sm border-t border-outline-variant pt-space-sm">
          <p className="font-body-sm text-body-sm text-on-surface-variant">
            Se le libera al comercio de a poco durante {campana.mesesLiberacion} meses
          </p>
          <BarraLiberacion liberado={liberado} />
        </div>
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
