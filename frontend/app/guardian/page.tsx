import type { Metadata } from "next";

import { Sello } from "@/components/barras";
import { Encabezado, Etiqueta, Pagina, Pie } from "@/components/encabezado";
import { FilaGuardian } from "@/components/fila-guardian";
import { CAMPANAS, liberacion } from "@/lib/campanas";
import { pesos } from "@/lib/formato";

export const metadata: Metadata = { title: "Guardián" };

// The guardian's screen is reached by its address only; it is not in the menu.
export default function Guardian() {
  const activas = CAMPANAS.filter((c) => c.estado === "activa");
  const congeladas = CAMPANAS.filter((c) => c.estado === "congelada");

  return (
    <>
      <Encabezado derecha={<Etiqueta>Guardián</Etiqueta>} />
      <Pagina>
        <h1 className="font-display-lg-mobile text-display-lg-mobile text-primary">
          Campañas activas
        </h1>
        <p className="border-2 border-stamp-green bg-surface-container-lowest p-space-md text-stamp-green">
          Congelar no le da plata a nadie del equipo. Lo que falta liberar pasa a
          los compradores.
        </p>

        <section aria-label="Campañas" className="flex flex-col gap-gutter">
          {activas.map((campana) => {
            const plata = liberacion(campana);
            return (
              <FilaGuardian
                key={campana.id}
                comercio={campana.comercio}
                barrio={campana.barrio}
                detalle={`Falta liberar ${pesos(plata.faltaLiberar)} de ${pesos(plata.total)}`}
              />
            );
          })}

          {congeladas.map((campana) => (
            <article
              key={campana.id}
              className="flex flex-col gap-space-sm border border-primary-container bg-surface-container-lowest p-space-md"
            >
              <div className="flex items-start justify-between gap-space-sm">
                <div className="flex flex-col">
                  <h2 className="font-headline-sm text-headline-sm text-primary">
                    {campana.comercio}
                  </h2>
                  <span className="font-body-sm text-body-sm text-on-surface-variant">
                    {campana.barrio}
                  </span>
                </div>
                <Sello>Congelada</Sello>
              </div>
              <p className="text-primary tabular-nums">
                {pesos(liberacion(campana).faltaLiberar)} pasan a los compradores a
                medida que se liberan
              </p>
            </article>
          ))}

          {activas.length === 0 && congeladas.length === 0 && (
            <p>No hay campañas activas.</p>
          )}
        </section>
      </Pagina>
      <Pie />
    </>
  );
}
