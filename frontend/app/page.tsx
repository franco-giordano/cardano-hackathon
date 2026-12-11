import Image from "next/image";
import Link from "next/link";
import { bonusBps } from "cardano-hackathon-off-chain/math";

import { BarraMeta, Sello } from "@/components/barras";
import { Encabezado, Pagina, Pie } from "@/components/encabezado";
import { InsigniaNivel } from "@/components/reputacion";
import { type Campana, CAMPANAS, porcentajeRecaudado } from "@/lib/campanas";
import { pesos, porcentaje } from "@/lib/formato";
import { nivelDe } from "@/lib/reputacion";

function plazo(campana: Campana): string {
  return campana.diasRestantes === 1 ? "Falta 1 día" : `Faltan ${campana.diasRestantes} días`;
}

function Tarjeta({ campana, primera }: { campana: Campana; primera: boolean }) {
  const avance = porcentajeRecaudado(campana);
  return (
    <Link
      href={`/campana/${campana.id}`}
      className="block border border-primary-container bg-surface-container-lowest transition-colors hover:bg-surface-container-low"
    >
      {campana.foto && (
        <div className="aspect-[3/2] w-full overflow-hidden border-b border-primary-container">
          <Image
            src={campana.foto}
            alt={campana.fotoAlt}
            width={960}
            height={644}
            sizes="(max-width: 28rem) 100vw, 28rem"
            priority={primera}
            className="h-full w-full object-cover"
          />
        </div>
      )}
      <div className="flex flex-col gap-space-sm p-space-md">
        <div className="flex items-baseline justify-between gap-space-sm">
          <h2 className="font-headline-md text-headline-md text-primary">{campana.comercio}</h2>
          <span className="shrink-0 font-label-md text-label-md text-primary-container">
            {campana.barrio}
          </span>
        </div>
        <InsigniaNivel nivel={nivelDe(campana.verificaciones)} />
        <p>{campana.proposito}</p>
        <div className="pt-space-xs">
          <BarraMeta porcentaje={avance} />
          <div className="mt-space-xs flex items-center justify-between font-body-sm text-body-sm text-on-surface-variant tabular-nums">
            <span>
              {pesos(campana.recaudado)} de {pesos(campana.meta)}
            </span>
            <span>{avance} %</span>
          </div>
        </div>
        <div className="mt-space-xs flex items-center justify-between gap-space-sm border-t border-primary-container pt-space-sm">
          <span className="font-headline-md text-headline-md text-stamp-red tabular-nums">
            {porcentaje(bonusBps(campana.tasa))} % más
          </span>
          {campana.estado === "juntando" ? (
            <span className="font-label-md text-label-md text-on-surface-variant">
              {plazo(campana)}
            </span>
          ) : (
            <Sello>Meta cumplida</Sello>
          )}
        </div>
      </div>
    </Link>
  );
}

export default function Explorar() {
  // Open raises first, then the ones that already made it; closed and failed
  // campaigns only show up for those who hold their credits.
  const campanas = [
    ...CAMPANAS.filter((c) => c.estado === "juntando"),
    ...CAMPANAS.filter((c) => c.estado === "activa"),
  ];
  return (
    <>
      <Encabezado />
      <Pagina>
        <section className="flex flex-col gap-space-sm">
          <h1 className="font-display-lg-mobile text-display-lg-mobile text-primary">
            Comercios de tu barrio
          </h1>
          <p className="text-on-surface-variant">
            Comprá créditos hoy y llevate más. Si el comercio cierra, lo que no
            se le liberó vuelve a vos.
          </p>
        </section>
        <section aria-label="Campañas abiertas" className="flex flex-col gap-gutter">
          {campanas.map((campana, i) => (
            <Tarjeta key={campana.id} campana={campana} primera={i === 0} />
          ))}
        </section>
      </Pagina>
      <Pie />
    </>
  );
}
