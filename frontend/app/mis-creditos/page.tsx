import type { Metadata } from "next";
import Link from "next/link";

import { BotonAccion } from "@/components/accion";
import { Encabezado, Pagina, Pie } from "@/components/encabezado";
import {
  buscarCampana,
  type Campana,
  MIS_TENENCIAS,
  reembolso,
} from "@/lib/campanas";
import { ESTILO_BOTON } from "@/lib/estilos";
import { pesos } from "@/lib/formato";

export const metadata: Metadata = { title: "Mis créditos" };

/** A green notice: what the buyer can get back, and why. */
function Proteccion({ children }: { children: React.ReactNode }) {
  return (
    <p className="border-2 border-stamp-green bg-surface p-space-sm font-body-sm text-body-sm text-stamp-green">
      {children}
    </p>
  );
}

function Tenencia({ campana, creditos }: { campana: Campana; creditos: bigint }) {
  return (
    <article className="flex flex-col gap-space-sm border border-primary-container bg-surface-container-lowest p-space-md">
      <div className="flex items-baseline justify-between gap-space-sm">
        <h2 className="font-headline-sm text-headline-sm text-on-surface">{campana.comercio}</h2>
        <span className="shrink-0 font-label-md text-label-md text-on-surface-variant">
          {campana.barrio}
        </span>
      </div>
      <p className="font-label-lg text-label-lg text-primary-container tabular-nums">
        {pesos(creditos)} en créditos
      </p>

      {campana.estado === "activa" && (
        <>
          <p>Podés gastarlos en el local cuando quieras.</p>
          <Link href={`/canjear/${campana.id}`} className={`${ESTILO_BOTON.primario} w-full`}>
            Canjear
          </Link>
        </>
      )}

      {campana.estado === "juntando" && (
        <p>
          La campaña sigue abierta,{" "}
          {campana.diasRestantes === 1 ? "falta 1 día" : `faltan ${campana.diasRestantes} días`}.
          Vas a poder canjear cuando se cumpla la meta.
        </p>
      )}

      {campana.estado === "congelada" && (
        <>
          <Proteccion>
            El comercio cerró. Hoy podés recuperar {pesos(reembolso(campana, creditos))} y
            el resto a medida que se libere.
          </Proteccion>
          <BotonAccion verbo="recuperar tu plata">Recuperar mi plata</BotonAccion>
        </>
      )}

      {campana.estado === "fallida" && (
        <>
          <Proteccion>
            La campaña no llegó a la meta. Recuperás los{" "}
            {pesos(reembolso(campana, creditos))} que pusiste.
          </Proteccion>
          <BotonAccion verbo="recuperar tu plata">Recuperar mi plata</BotonAccion>
        </>
      )}
    </article>
  );
}

export default function MisCreditos() {
  const tenencias = MIS_TENENCIAS.flatMap((t) => {
    const campana = buscarCampana(t.campanaId);
    return campana ? [{ campana, creditos: t.creditos }] : [];
  });
  const total = tenencias.reduce((suma, t) => suma + t.creditos, 0n);

  return (
    <>
      <Encabezado />
      <Pagina>
        <h1 className="font-display-lg-mobile text-display-lg-mobile text-primary">
          Mis créditos
        </h1>

        {tenencias.length === 0 ? (
          <section className="flex flex-col gap-space-md border border-primary-container bg-surface-container-lowest p-space-md">
            <p>Todavía no compraste créditos en ningún comercio.</p>
            <Link href="/" className={`${ESTILO_BOTON.primario} w-full`}>
              Explorar comercios
            </Link>
          </section>
        ) : (
          <>
            <section className="torn-edge-bottom mb-2 flex flex-col gap-space-xs border-x border-t border-on-secondary-fixed bg-secondary-container p-space-lg">
              <span className="font-label-lg text-label-lg text-on-secondary-fixed">
                Tenés en total
              </span>
              <span className="font-display-lg text-display-lg text-stamp-red tabular-nums">
                {pesos(total)}
              </span>
              <span className="text-on-secondary-fixed">
                en créditos en{" "}
                {tenencias.length === 1 ? "1 comercio" : `${tenencias.length} comercios`}
              </span>
            </section>

            <section aria-label="Tus créditos por comercio" className="flex flex-col gap-gutter">
              {tenencias.map((t) => (
                <Tenencia key={t.campana.id} campana={t.campana} creditos={t.creditos} />
              ))}
            </section>

            <Link
              href="/"
              className="self-start font-label-lg text-label-lg text-primary-container underline underline-offset-4"
            >
              Explorar más comercios
            </Link>
          </>
        )}
      </Pagina>
      <Pie />
    </>
  );
}
