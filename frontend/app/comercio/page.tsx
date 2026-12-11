import type { Metadata } from "next";
import Link from "next/link";

import { BotonAccion } from "@/components/accion";
import { Sello } from "@/components/barras";
import { Encabezado, Etiqueta, Pagina, Pie } from "@/components/encabezado";
import { Icono } from "@/components/icono";
import { buscarCampana, liberacion, MI_COMERCIO } from "@/lib/campanas";
import { ESTILO_BOTON } from "@/lib/estilos";
import { pesos } from "@/lib/formato";

export const metadata: Metadata = { title: "Mi comercio" };

// DEMO DATA, like the campaigns: the shop's recent activity.
const MOVIMIENTOS = [
  { que: "Lucía canjeó $2.500", cuando: "hoy" },
  { que: "Cobraste $120.000", cuando: "hace 9 días" },
  { que: "Tomás canjeó $4.000", cuando: "hace 11 días" },
];

export default function PanelDelComercio() {
  const campana = buscarCampana(MI_COMERCIO);

  if (!campana) {
    return (
      <>
        <Encabezado />
        <Pagina>
          <h1 className="font-display-lg-mobile text-display-lg-mobile text-primary">
            Tu comercio
          </h1>
          <p>
            Todavía no tenés una campaña. Tus clientes te adelantan la plata y
            vos les das un extra en consumo.
          </p>
          <Link href="/comercio/crear" className={`${ESTILO_BOTON.primario} w-full`}>
            Crear una campaña
          </Link>
        </Pagina>
        <Pie />
      </>
    );
  }

  const plata = liberacion(campana);
  const mes = Math.min(campana.mesesTranscurridos, campana.mesesLiberacion);

  return (
    <>
      <Encabezado derecha={<Etiqueta>{campana.comercio}</Etiqueta>} />
      <Pagina>
        <section className="flex flex-col gap-space-xs">
          <div className="flex items-center justify-between gap-space-sm">
            <h1 className="font-display-lg-mobile text-display-lg-mobile text-primary">
              Tu campaña
            </h1>
            <Sello>Meta cumplida</Sello>
          </div>
          <p className="tabular-nums">
            Juntaste {pesos(campana.recaudado)} entre {campana.compradores} vecinos
          </p>
        </section>

        <section className="torn-edge-bottom mb-2 flex flex-col gap-space-sm border-x border-t border-on-secondary-fixed bg-secondary-container p-space-lg">
          <span className="font-label-lg text-label-lg text-on-secondary-fixed">
            Tenés para cobrar
          </span>
          <span className="font-display-lg text-display-lg text-stamp-red tabular-nums">
            {pesos(plata.paraCobrar)}
          </span>
          {plata.paraCobrar > 0n ? (
            <>
              <BotonAccion verbo="cobrar">Cobrar {pesos(plata.paraCobrar)}</BotonAccion>
              <p className="font-body-sm text-body-sm text-on-secondary-fixed">
                Te conviene cobrar seguido.
              </p>
            </>
          ) : (
            <p className="font-body-sm text-body-sm text-on-secondary-fixed">
              Ya cobraste todo lo liberado hasta hoy. El mes que viene se libera más.
            </p>
          )}
        </section>

        <section className="flex flex-col gap-space-md border border-primary-container bg-surface-container-lowest p-space-md">
          <h2 className="font-headline-sm text-headline-sm text-primary">
            Cómo se libera tu plata
          </h2>
          <div className="h-4 w-full border border-primary-container">
            <div
              className="h-full bg-primary-container"
              style={{ width: `${plata.porcentaje}%` }}
            />
          </div>
          <div className="grid grid-cols-2 gap-space-sm tabular-nums">
            <div className="flex items-start gap-space-sm">
              <span className="mt-1.5 inline-block h-3 w-3 shrink-0 bg-primary-container" />
              <div className="flex flex-col">
                <span className="font-body-sm text-body-sm">Ya se te liberó</span>
                <span className="font-label-lg text-label-lg">{pesos(plata.liberado)}</span>
              </div>
            </div>
            <div className="flex items-start gap-space-sm">
              <span className="mt-1.5 inline-block h-3 w-3 shrink-0 border border-primary-container" />
              <div className="flex flex-col">
                <span className="font-body-sm text-body-sm">Falta liberar</span>
                <span className="font-label-lg text-label-lg">{pesos(plata.faltaLiberar)}</span>
              </div>
            </div>
          </div>
          <p className="font-body-sm text-body-sm text-on-surface-variant">
            Se libera de a poco durante {campana.mesesLiberacion} meses. Vas por el mes {mes}.
          </p>
        </section>

        <section className="flex flex-col gap-space-md border border-primary-container bg-surface-container-lowest p-space-md">
          <h2 className="font-headline-sm text-headline-sm text-primary">Canjes</h2>
          <p className="tabular-nums">
            Tus clientes todavía tienen {pesos(campana.creditosEnCirculacion)} en créditos
            para gastar
          </p>
          <BotonAccion verbo="confirmar un canje" variante="secundario">
            <Icono nombre="escanear" />
            Escanear el código de un cliente
          </BotonAccion>
        </section>

        <section className="flex flex-col border border-primary-container bg-surface-container-lowest p-space-md">
          <h2 className="border-b border-primary-container pb-space-sm font-headline-sm text-headline-sm text-primary">
            Últimos movimientos
          </h2>
          <ul className="flex flex-col divide-y divide-primary-container">
            {MOVIMIENTOS.map((m) => (
              <li
                key={m.que}
                className="flex items-baseline justify-between gap-space-sm py-space-sm last:pb-0"
              >
                <span>{m.que}</span>
                <span className="shrink-0 font-body-sm text-body-sm text-on-surface-variant">
                  {m.cuando}
                </span>
              </li>
            ))}
          </ul>
        </section>

        <Link
          href="/comercio/crear"
          className="self-start font-label-lg text-label-lg text-primary-container underline underline-offset-4"
        >
          Crear otra campaña
        </Link>

        <section className="flex flex-col gap-space-sm">
          <h2 className="font-headline-sm text-headline-sm text-on-surface">
            ¿Vas a cerrar el comercio?
          </h2>
          <p className="font-body-sm text-body-sm text-on-surface-variant">
            Si congelás la campaña, lo que falta liberar vuelve a tus clientes.
          </p>
          <BotonAccion verbo="congelar la campaña" variante="peligro-texto" ancho={false}>
            Congelar la campaña
          </BotonAccion>
        </section>
      </Pagina>
      <Pie />
    </>
  );
}
