import Link from "next/link";
import { Suspense } from "react";

import { BotonBilletera } from "./boton-billetera";
import { Icono } from "./icono";
import { Navegacion } from "./navegacion";

/** The outlined label that names the shop whose screen this is. */
export function Etiqueta({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex min-h-[40px] items-center border-2 border-primary-container px-space-md font-label-md text-label-md text-primary-container">
      {children}
    </span>
  );
}

/**
 * How wide a screen's content runs. On a phone both are the same column; from
 * `lg` up the wide one opens for screens that lay cards out in a grid, and the
 * narrow one stays put because a form reads worse stretched.
 */
const ANCHO = {
  angosta: "max-w-md",
  ancha: "max-w-md lg:max-w-5xl xl:max-w-6xl 2xl:max-w-7xl",
} as const;

/**
 * The slim bar on top of every screen. The right side is the wallet button
 * unless the screen passes something else (see `Etiqueta`). On a phone the
 * sections sit in a second row; from `lg` up they share the bar's one row.
 */
export function Encabezado({ derecha }: { derecha?: React.ReactNode }) {
  return (
    <header className="sticky top-0 z-20 w-full border-b border-primary-container bg-surface">
      <div
        className={`mx-auto grid w-full grid-cols-[1fr_auto] items-center gap-x-space-sm px-margin lg:grid-cols-[auto_1fr_auto] lg:gap-x-space-xl ${ANCHO.ancha}`}
      >
        <Link
          href="/"
          className="flex items-center gap-space-sm justify-self-start font-headline-sm text-headline-sm text-primary"
        >
          <Icono nombre="comercio" className="text-primary-container" />
          <span>Adelanto</span>
        </Link>
        <div className="flex py-space-sm lg:col-start-3 lg:row-start-1">
          {derecha ?? <BotonBilletera />}
        </div>
        <Suspense>
          <Navegacion />
        </Suspense>
      </div>
    </header>
  );
}

/**
 * The column every screen's content sits in: narrow unless the screen asks for
 * the wide one.
 */
export function Pagina({
  ancho = "angosta",
  children,
}: {
  ancho?: keyof typeof ANCHO;
  children: React.ReactNode;
}) {
  return (
    <main
      className={`mx-auto flex w-full flex-1 flex-col gap-space-lg px-margin py-space-lg ${ANCHO[ancho]}`}
    >
      {children}
    </main>
  );
}
