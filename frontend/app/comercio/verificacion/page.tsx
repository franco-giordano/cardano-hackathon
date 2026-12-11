import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { BotonVerificar } from "@/components/boton-verificar";
import { Encabezado, Etiqueta, Pagina, Pie } from "@/components/encabezado";
import { Icono } from "@/components/icono";
import { Chequeos } from "@/components/reputacion";
import { buscarCampana, MI_COMERCIO } from "@/lib/campanas";
import { porcentaje } from "@/lib/formato";
import {
  alcanza,
  EXTRA_MINIMO_BPS,
  faltantes,
  GRUPOS,
  nivelDe,
  NIVELES,
  NOMBRE_NIVEL,
} from "@/lib/reputacion";

export const metadata: Metadata = { title: "Verificación" };

// The checks the shop completes itself; the rest are earned over time.
const COMPLETABLES = new Set(GRUPOS[0].chequeos.map((chequeo) => chequeo.clave));
const TITULOS = new Map(
  GRUPOS.flatMap((grupo) => grupo.chequeos).map((c) => [c.clave, c.titulo]),
);

export default function Verificacion() {
  const campana = buscarCampana(MI_COMERCIO);
  if (!campana) notFound();

  const hechas = campana.verificaciones;
  const nivel = nivelDe(hechas);

  return (
    <>
      <Encabezado derecha={<Etiqueta>{campana.comercio}</Etiqueta>} />
      <Pagina>
        <Link
          href="/comercio"
          className="flex items-center gap-space-xs self-start font-label-md text-label-md text-primary-container"
        >
          <Icono nombre="volver" className="h-4 w-4" />
          Tu comercio
        </Link>

        <section className="flex flex-col gap-space-sm">
          <h1 className="font-display-lg-mobile text-display-lg-mobile text-primary">
            Tu reputación
          </h1>
          <p className="text-on-surface-variant">
            Cuanto más sepan tus clientes de vos, menos extra tenés que darles
            para que te adelanten la plata.
          </p>
        </section>

        <section
          aria-label="Niveles"
          className="flex flex-col border border-primary-container bg-surface-container-lowest"
        >
          {NIVELES.map((escalon) => {
            const actual = escalon === nivel;
            const falta = faltantes(escalon, hechas).length;
            return (
              <div
                key={escalon}
                className={`flex flex-col gap-space-xs border-b border-primary-container p-space-md last:border-b-0 ${
                  actual ? "bg-secondary-container text-on-secondary-fixed" : ""
                }`}
              >
                <div className="flex items-baseline justify-between gap-space-sm">
                  <h2 className="font-headline-sm text-headline-sm">
                    {NOMBRE_NIVEL[escalon]}
                  </h2>
                  <span className="shrink-0 font-label-md text-label-md">
                    {actual
                      ? "Tu nivel"
                      : alcanza(nivel, escalon)
                        ? "Ya lo pasaste"
                        : falta === 1
                          ? "Te falta 1 paso"
                          : `Te faltan ${falta} pasos`}
                  </span>
                </div>
                <p className="font-body-sm text-body-sm tabular-nums">
                  Tenés que dar al menos {porcentaje(EXTRA_MINIMO_BPS[escalon])} % de extra
                </p>
              </div>
            );
          })}
        </section>

        <section className="flex flex-col gap-space-md border border-primary-container bg-surface-container-lowest p-space-md">
          <h2 className="border-b border-primary-container pb-space-xs font-headline-sm text-headline-sm text-primary">
            Tus verificaciones
          </h2>
          <Chequeos
            hechas={hechas}
            conDetalle
            pendiente={(clave) =>
              COMPLETABLES.has(clave) ? (
                <BotonVerificar titulo={TITULOS.get(clave) ?? ""} />
              ) : null
            }
          />
        </section>
      </Pagina>
      <Pie />
    </>
  );
}
