import Link from "next/link";
import { Suspense } from "react";

import { BotonBilletera } from "./boton-billetera";
import { Icono } from "./icono";
import { Navegacion } from "./navegacion";

/** The outlined label that names who is using a screen (a shop, the guardian). */
export function Etiqueta({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex min-h-[40px] items-center border-2 border-primary-container px-space-md font-label-md text-label-md text-primary-container">
      {children}
    </span>
  );
}

/**
 * The slim bar on top of every screen. The right side is the wallet button
 * unless the screen passes something else (see `Etiqueta`).
 */
export function Encabezado({ derecha }: { derecha?: React.ReactNode }) {
  return (
    <header className="sticky top-0 z-20 w-full border-b border-primary-container bg-surface">
      <div className="mx-auto flex w-full max-w-md items-center justify-between gap-space-sm px-margin py-space-sm">
        <Link
          href="/"
          className="flex items-center gap-space-sm font-headline-sm text-headline-sm text-primary"
        >
          <Icono nombre="comercio" className="text-primary-container" />
          <span>Adelanto</span>
        </Link>
        {derecha ?? <BotonBilletera />}
      </div>
      <Suspense>
        <Navegacion />
      </Suspense>
    </header>
  );
}

/** The column every screen's content sits in. */
export function Pagina({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-space-lg px-margin py-space-lg">
      {children}
    </main>
  );
}

export function Pie() {
  return (
    <footer className="mt-auto w-full border-t border-primary-container bg-surface px-margin py-space-md">
      <p className="mx-auto max-w-md font-body-sm text-body-sm text-on-surface-variant">
        Montos de referencia. Versión de prueba.
      </p>
    </footer>
  );
}
