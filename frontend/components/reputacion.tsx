import {
  GRUPOS,
  type Nivel,
  NOMBRE_NIVEL,
  type Verificacion,
} from "@/lib/reputacion";
import { Icono } from "./icono";

/** A shop's level next to its name: a green tick once it is verified. */
export function InsigniaNivel({ nivel }: { nivel: Nivel }) {
  if (nivel === "nuevo") {
    return (
      <span className="font-label-md text-label-md text-on-surface-variant">
        Comercio nuevo
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-space-xs font-label-md text-label-md text-stamp-green">
      <Icono nombre="listo" className="h-4 w-4" />
      {NOMBRE_NIVEL[nivel]}
    </span>
  );
}

/**
 * Every check, grouped, with the ones the shop has passed ticked. `pendiente`
 * renders what goes next to a check that is still missing (the shop's own
 * screen puts a button there); `conDetalle` adds what each check means.
 */
export function Chequeos({
  hechas,
  conDetalle = false,
  pendiente,
}: {
  hechas: readonly Verificacion[];
  conDetalle?: boolean;
  pendiente?: (clave: Verificacion) => React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-space-md">
      {GRUPOS.map((grupo) => (
        <div key={grupo.nombre} className="flex flex-col gap-space-xs">
          <h3 className="font-label-lg text-label-lg text-on-surface">{grupo.nombre}</h3>
          <ul className="flex flex-col divide-y divide-outline-variant">
            {grupo.chequeos.map((chequeo) => {
              const hecha = hechas.includes(chequeo.clave);
              return (
                <li key={chequeo.clave} className="flex flex-col gap-space-xs py-space-sm">
                  <div className="flex items-center justify-between gap-space-sm">
                    <span className={hecha ? "" : "text-on-surface-variant"}>
                      {chequeo.titulo}
                    </span>
                    {hecha ? (
                      <span className="inline-flex shrink-0 items-center gap-space-xs font-label-md text-label-md text-stamp-green">
                        <Icono nombre="listo" className="h-4 w-4" />
                        Listo
                      </span>
                    ) : (
                      <span className="shrink-0 font-label-md text-label-md text-on-surface-variant">
                        Pendiente
                      </span>
                    )}
                  </div>
                  {conDetalle && (
                    <p className="font-body-sm text-body-sm text-on-surface-variant">
                      {chequeo.detalle}
                    </p>
                  )}
                  {!hecha && pendiente?.(chequeo.clave)}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}
