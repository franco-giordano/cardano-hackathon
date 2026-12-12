"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const SECCIONES = [
  { href: "/", nombre: "Explorar", incluye: ["/campana"] },
  { href: "/mis-creditos", nombre: "Mis créditos", incluye: ["/canjear"] },
  { href: "/comercio", nombre: "Mi comercio", incluye: [] as string[] },
];

function esActual(ruta: string, seccion: (typeof SECCIONES)[number]): boolean {
  if (seccion.href === "/") {
    return ruta === "/" || seccion.incluye.some((p) => ruta.startsWith(p));
  }
  return (
    ruta.startsWith(seccion.href) || seccion.incluye.some((p) => ruta.startsWith(p))
  );
}

/**
 * The three places a person goes: browse, what they hold, their own shop. It
 * is a cell of the header's grid: a full row of equal tabs on a phone, and from
 * `lg` up a group beside the name, as tall as the bar so the marker of the
 * current section still rests on the bar's bottom edge.
 */
export function Navegacion() {
  const ruta = usePathname();
  return (
    <nav
      aria-label="Secciones"
      className="col-span-2 flex lg:col-span-1 lg:col-start-2 lg:row-start-1 lg:self-stretch"
    >
      {SECCIONES.map((seccion) => {
        const actual = esActual(ruta, seccion);
        return (
          <Link
            key={seccion.href}
            href={seccion.href}
            aria-current={actual ? "page" : undefined}
            className={`flex min-h-[44px] flex-1 items-center justify-center border-b-4 font-label-md text-label-md transition-colors lg:flex-none lg:px-space-md lg:pt-1 ${
              actual
                ? "border-primary-container text-primary"
                : "border-transparent text-on-surface-variant hover:text-primary"
            }`}
          >
            {seccion.nombre}
          </Link>
        );
      })}
    </nav>
  );
}
