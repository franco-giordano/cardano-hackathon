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

/** The three places a person goes: browse, what they hold, their own shop. */
export function Navegacion() {
  const ruta = usePathname();
  return (
    <nav aria-label="Secciones" className="mx-auto flex w-full max-w-md px-margin">
      {SECCIONES.map((seccion) => {
        const actual = esActual(ruta, seccion);
        return (
          <Link
            key={seccion.href}
            href={seccion.href}
            aria-current={actual ? "page" : undefined}
            className={`flex min-h-[44px] flex-1 items-center justify-center border-b-4 font-label-md text-label-md transition-colors ${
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
