// Class lists shared by server and client components. They live in a plain
// module because a server component cannot read values exported from a
// "use client" file.

const BASE =
  "inline-flex min-h-[48px] items-center justify-center gap-space-sm px-space-md font-label-lg text-label-lg transition-colors";

/** The title of a screen: the phone size, and the larger one from `lg` up. */
export const TITLE_STYLE =
  "font-display-lg-mobile text-display-lg-mobile text-primary lg:text-display-lg";

/**
 * A list of cards: one under the other on a phone, side by side from `lg` up
 * (inside a wide `Page`). Each card keeps its own height.
 */
export const GRID_STYLE =
  "grid grid-cols-1 items-start gap-space-lg lg:grid-cols-2 xl:grid-cols-3";

/** Button looks, shared with links that should read as buttons. */
export const BUTTON_STYLE = {
  primary: `${BASE} border-2 border-primary-container bg-primary-container text-on-primary hover:border-primary hover:bg-primary`,
  secondary: `${BASE} border-2 border-primary-container bg-surface text-primary-container hover:bg-primary-container hover:text-on-primary`,
  danger: `${BASE} border-2 border-stamp-red bg-stamp-red text-on-primary hover:brightness-90`,
  "danger-outline": `${BASE} border-2 border-stamp-red bg-surface-container-lowest text-stamp-red hover:bg-stamp-red hover:text-on-primary`,
  "danger-text": "self-start font-label-lg text-label-lg text-stamp-red underline-offset-4 hover:underline",
} as const;
