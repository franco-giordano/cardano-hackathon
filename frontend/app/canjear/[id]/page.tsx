import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { Encabezado, Pagina, Pie } from "@/components/encabezado";
import { Icono } from "@/components/icono";
import { ValeCanje } from "@/components/vale-canje";
import { buscarCampana, MIS_TENENCIAS, paraUsar } from "@/lib/campanas";
import { pesos } from "@/lib/formato";

/**
 * What the buyer can spend today in an active campaign, or undefined if there
 * is nothing: credits that have not been delivered yet cannot be redeemed.
 */
function tenenciaCanjeable(id: string) {
  const tenencia = MIS_TENENCIAS.find((t) => t.campanaId === id);
  const campana = buscarCampana(id);
  if (!tenencia || !campana || campana.estado !== "activa") return undefined;
  const creditos = paraUsar(campana, tenencia);
  return creditos > 0n ? { campana, creditos } : undefined;
}

export function generateStaticParams() {
  return MIS_TENENCIAS.filter((t) => tenenciaCanjeable(t.campanaId)).map((t) => ({
    id: t.campanaId,
  }));
}

export async function generateMetadata({
  params,
}: PageProps<"/canjear/[id]">): Promise<Metadata> {
  const tenencia = tenenciaCanjeable((await params).id);
  return tenencia ? { title: `Canjear en ${tenencia.campana.comercio}` } : {};
}

// The shop depends on the address, so it streams in behind the header.
export default function Canjear({ params }: PageProps<"/canjear/[id]">) {
  return (
    <>
      <Encabezado />
      <Suspense
        fallback={
          <Pagina>
            <p className="text-on-surface-variant">Cargando tus créditos…</p>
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
  const tenencia = tenenciaCanjeable(id);
  if (!tenencia) notFound();
  const { campana, creditos } = tenencia;

  return (
    <Pagina>
      <Link
        href="/mis-creditos"
        className="flex items-center gap-space-xs self-start font-label-lg text-label-lg text-primary-container"
      >
        <Icono nombre="volver" />
        Volver
      </Link>
      <section className="flex flex-col gap-space-xs">
        <h1 className="font-headline-lg text-headline-lg text-primary">
          Canjear en {campana.comercio}
        </h1>
        <p className="text-on-surface-variant tabular-nums">
          Tenés {pesos(creditos)} para usar hoy
        </p>
      </section>
      <ValeCanje campanaId={campana.id} creditos={creditos} />
    </Pagina>
  );
}
