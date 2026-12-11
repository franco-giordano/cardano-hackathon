import type { Metadata } from "next";
import Link from "next/link";

import { BotonAccion } from "@/components/accion";
import { Encabezado, Pagina, Pie } from "@/components/encabezado";
import {
  buscarCampana,
  type Campana,
  describirEntregas,
  entregasHechas,
  MIS_TENENCIAS,
  paraUsar,
  reembolso,
  reparto,
  semanas,
  semanasParaProxima,
  type Tenencia as DatosTenencia,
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

/** An active campaign: what can be spent today and what is still to come. */
function Activa({ campana, tenencia }: { campana: Campana; tenencia: DatosTenencia }) {
  const disponibles = paraUsar(campana, tenencia);
  const { porEntregar, proxima } = reparto(campana, tenencia.creditos);
  const faltan = semanasParaProxima(campana);
  return (
    <>
      <p className="font-label-lg text-label-lg text-primary-container tabular-nums">
        {pesos(disponibles)} para usar hoy
      </p>
      <p className="font-body-sm text-body-sm text-on-surface-variant tabular-nums">
        Recibiste {entregasHechas(campana)} de {campana.entregas.cantidad} entregas.{" "}
        {faltan === null
          ? "Ya te llegaron todos tus créditos."
          : `En ${semanas(faltan)} te llegan ${pesos(proxima)} más; en total te faltan recibir ${pesos(porEntregar)}.`}
      </p>
      {disponibles > 0n ? (
        <Link href={`/canjear/${campana.id}`} className={`${ESTILO_BOTON.primario} w-full`}>
          Canjear
        </Link>
      ) : (
        <p>Ya usaste todo lo que te llegó hasta hoy.</p>
      )}
    </>
  );
}

function Tenencia({ campana, tenencia }: { campana: Campana; tenencia: DatosTenencia }) {
  return (
    <article className="flex flex-col gap-space-sm border border-primary-container bg-surface-container-lowest p-space-md">
      <div className="flex items-baseline justify-between gap-space-sm">
        <h2 className="font-headline-sm text-headline-sm text-on-surface">{campana.comercio}</h2>
        <span className="shrink-0 font-label-md text-label-md text-on-surface-variant">
          {campana.barrio}
        </span>
      </div>

      {campana.estado === "activa" && <Activa campana={campana} tenencia={tenencia} />}

      {campana.estado === "juntando" && (
        <>
          <p className="font-label-lg text-label-lg text-primary-container tabular-nums">
            {pesos(tenencia.creditos)} en créditos
          </p>
          <p>
            La campaña sigue abierta,{" "}
            {campana.diasRestantes === 1 ? "falta 1 día" : `faltan ${campana.diasRestantes} días`}.
            Cuando se cumpla la meta te llegan en {describirEntregas(campana.entregas)}.
          </p>
        </>
      )}

      {campana.estado === "fallida" && (
        <>
          <p className="font-label-lg text-label-lg text-primary-container tabular-nums">
            {pesos(tenencia.creditos)} en créditos
          </p>
          <Proteccion>
            La campaña no llegó a la meta. Recuperás los{" "}
            {pesos(reembolso(campana, tenencia.creditos))} que pusiste.
          </Proteccion>
          <BotonAccion verbo="recuperar tu plata">Recuperar mi plata</BotonAccion>
        </>
      )}
    </article>
  );
}

export default function MisCreditos() {
  const tenencias = MIS_TENENCIAS.flatMap((tenencia) => {
    const campana = buscarCampana(tenencia.campanaId);
    return campana ? [{ campana, tenencia }] : [];
  });
  // Failed campaigns are money to get back, not credits to spend.
  const vigentes = tenencias.filter((t) => t.campana.estado !== "fallida");
  const hoy = vigentes.reduce((suma, t) => suma + paraUsar(t.campana, t.tenencia), 0n);
  const despues = vigentes.reduce(
    (suma, t) => suma + reparto(t.campana, t.tenencia.creditos).porEntregar,
    0n,
  );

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
                Tenés para usar hoy
              </span>
              <span className="font-display-lg text-display-lg text-stamp-red tabular-nums">
                {pesos(hoy)}
              </span>
              <span className="text-on-secondary-fixed tabular-nums">
                y {pesos(despues)} más que te van a ir llegando
              </span>
            </section>

            <section aria-label="Tus créditos por comercio" className="flex flex-col gap-gutter">
              {tenencias.map((t) => (
                <Tenencia key={t.campana.id} campana={t.campana} tenencia={t.tenencia} />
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
