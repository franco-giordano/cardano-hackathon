import type { Metadata } from "next";
import Link from "next/link";

import { BotonAccion } from "@/components/accion";
import { Sello } from "@/components/barras";
import { Encabezado, Etiqueta, Pagina, Pie } from "@/components/encabezado";
import { Icono } from "@/components/icono";
import { InsigniaNivel } from "@/components/reputacion";
import {
  buscarCampana,
  deuda,
  entregasHechas,
  MI_COMERCIO,
  pagoAlComercio,
  semanas,
  semanasParaProxima,
} from "@/lib/campanas";
import { ESTILO_BOTON } from "@/lib/estilos";
import { pesos } from "@/lib/formato";
import { alcanza, faltantes, nivelDe, NIVELES, NOMBRE_NIVEL } from "@/lib/reputacion";

export const metadata: Metadata = { title: "Mi comercio" };

// DEMO DATA, like the campaigns: the shop's recent activity.
const MOVIMIENTOS = [
  { que: "Lucía canjeó $2.500", cuando: "hoy" },
  { que: "Tomás canjeó $4.000", cuando: "hace 4 días" },
  { que: "Recibiste $1.440.000", cuando: "hace 3 semanas" },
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

  const creditos = deuda(campana);
  const faltan = semanasParaProxima(campana);
  const canjeable =
    creditos.enCirculacion === 0n
      ? 0
      : Number((creditos.canjeables * 100n) / creditos.enCirculacion);
  const nivel = nivelDe(campana.verificaciones);
  const siguiente = NIVELES.find((n) => !alcanza(nivel, n));
  const pasos = siguiente ? faltantes(siguiente, campana.verificaciones).length : 0;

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
          <span className="font-label-lg text-label-lg text-on-secondary-fixed">Recibiste</span>
          <span className="font-display-lg text-display-lg text-stamp-red tabular-nums">
            {pesos(pagoAlComercio(campana))}
          </span>
          <p className="font-body-sm text-body-sm text-on-secondary-fixed">
            Te llegó todo junto cuando se cumplió la meta.
          </p>
        </section>

        <section className="flex flex-col gap-space-md border border-primary-container bg-surface-container-lowest p-space-md">
          <h2 className="font-headline-sm text-headline-sm text-primary">
            Lo que les debés a tus clientes
          </h2>
          <p className="tabular-nums">
            Todavía tienen {pesos(creditos.enCirculacion)} en créditos para gastar en
            tu local.
          </p>
          <div className="h-4 w-full border border-primary-container">
            <div className="h-full bg-primary-container" style={{ width: `${canjeable}%` }} />
          </div>
          <div className="grid grid-cols-2 gap-space-sm tabular-nums">
            <div className="flex items-start gap-space-sm">
              <span className="mt-1.5 inline-block h-3 w-3 shrink-0 bg-primary-container" />
              <div className="flex flex-col">
                <span className="font-body-sm text-body-sm">Te pueden canjear hoy</span>
                <span className="font-label-lg text-label-lg">{pesos(creditos.canjeables)}</span>
              </div>
            </div>
            <div className="flex items-start gap-space-sm">
              <span className="mt-1.5 inline-block h-3 w-3 shrink-0 border border-primary-container" />
              <div className="flex flex-col">
                <span className="font-body-sm text-body-sm">Les llega más adelante</span>
                <span className="font-label-lg text-label-lg">{pesos(creditos.porEntregar)}</span>
              </div>
            </div>
          </div>
          <p className="font-body-sm text-body-sm text-on-surface-variant tabular-nums">
            Van {entregasHechas(campana)} de {campana.entregas.cantidad} entregas.{" "}
            {faltan === null
              ? "Tus clientes ya recibieron todos sus créditos."
              : `En ${semanas(faltan)} les llegan ${pesos(creditos.proxima)} más.`}
          </p>
          <BotonAccion verbo="confirmar un canje" variante="secundario">
            <Icono nombre="escanear" />
            Escanear el código de un cliente
          </BotonAccion>
        </section>

        <section className="flex flex-col gap-space-sm border border-primary-container bg-surface-container-lowest p-space-md">
          <div className="flex items-baseline justify-between gap-space-sm">
            <h2 className="font-headline-sm text-headline-sm text-primary">Tu reputación</h2>
            <InsigniaNivel nivel={nivel} />
          </div>
          {siguiente ? (
            <p>
              {pasos === 1 ? "Te falta 1 paso" : `Te faltan ${pasos} pasos`} para ser{" "}
              {NOMBRE_NIVEL[siguiente]} y poder dar menos extra en tu próxima campaña.
            </p>
          ) : (
            <p>Llegaste al nivel más alto: sos de los comercios que menos extra tienen que dar.</p>
          )}
          <Link
            href="/comercio/verificacion"
            className="self-start font-label-lg text-label-lg text-primary-container underline underline-offset-4"
          >
            Ver mis verificaciones
          </Link>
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
      </Pagina>
      <Pie />
    </>
  );
}
