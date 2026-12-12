// Class lists shared by server and client components. They live in a plain
// module because a server component cannot read values exported from a
// "use client" file.

const BASE =
  "inline-flex min-h-[48px] items-center justify-center gap-space-sm px-space-md font-label-lg text-label-lg transition-colors";

/** The title of a screen: the phone size, and the larger one from `lg` up. */
export const ESTILO_TITULO =
  "font-display-lg-mobile text-display-lg-mobile text-primary lg:text-display-lg";

/**
 * A list of cards: one under the other on a phone, side by side from `lg` up
 * (inside a wide `Pagina`). Each card keeps its own height.
 */
export const ESTILO_GRILLA =
  "grid grid-cols-1 items-start gap-space-lg lg:grid-cols-2 xl:grid-cols-3";

/** Button looks, shared with links that should read as buttons. */
export const ESTILO_BOTON = {
  primario: `${BASE} border-2 border-primary-container bg-primary-container text-on-primary hover:border-primary hover:bg-primary`,
  secundario: `${BASE} border-2 border-primary-container bg-surface text-primary-container hover:bg-primary-container hover:text-on-primary`,
  peligro: `${BASE} border-2 border-stamp-red bg-stamp-red text-on-primary hover:brightness-90`,
  "peligro-contorno": `${BASE} border-2 border-stamp-red bg-surface-container-lowest text-stamp-red hover:bg-stamp-red hover:text-on-primary`,
  "peligro-texto": "self-start font-label-lg text-label-lg text-stamp-red underline-offset-4 hover:underline",
} as const;
