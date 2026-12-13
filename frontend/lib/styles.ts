// Class lists shared by server and client components. They live in a plain
// module because a server component cannot read values exported from a
// "use client" file.

/** How anything pressable moves: colours ease, and it gives a little under the finger. */
const PRESS =
  "transition-[background-color,color,box-shadow,transform,filter] duration-200 ease-out-quart active:scale-[0.97] disabled:opacity-50 disabled:active:scale-100";

const BASE =
  `inline-flex min-h-[48px] items-center justify-center gap-space-sm rounded-full px-space-lg text-center font-label-lg text-label-lg ${PRESS}`;

/** The title of a screen: the phone size, and the larger one from `lg` up. */
export const TITLE_STYLE =
  "font-display-lg-mobile text-display-lg-mobile text-on-surface lg:text-display-lg";

/**
 * A list of cards: one under the other on a phone, side by side from `lg` up
 * (inside a wide `Page`). Each card keeps its own height.
 */
export const GRID_STYLE =
  "grid grid-cols-1 items-start gap-gutter lg:grid-cols-2 xl:grid-cols-3";

/** A white sheet on the grey ground. Bare, for a card that lays its own contents out. */
export const CARD_SURFACE_STYLE = "rounded-card bg-surface-container-lowest p-space-md lg:p-space-lg";

/** The sheet holding one subject, its parts one under the other. */
export const CARD_STYLE = `flex flex-col gap-space-sm ${CARD_SURFACE_STYLE}`;

/** The title of a card. */
export const CARD_TITLE_STYLE = "font-headline-sm text-headline-sm text-on-surface";

/** Something to type in. */
export const FIELD_STYLE =
  "min-h-[48px] w-full rounded-field bg-surface-container px-space-md py-space-sm text-on-surface transition-colors duration-200 placeholder:text-on-surface-variant/70 hover:bg-surface-container-high focus:bg-surface-container-lowest disabled:opacity-60";

/** A link inside a sentence, or an action that reads as one. */
export const LINK_STYLE =
  "font-semibold text-on-surface underline decoration-outline underline-offset-4 transition-colors duration-200 hover:text-primary hover:decoration-primary disabled:opacity-50";

/**
 * One of a set of choices, as a pill: `on` for the one picked, `off` for the
 * rest. Pick with `CHOICE_STYLE[picked ? "on" : "off"]`.
 */
const CHOICE = `inline-flex min-h-[44px] items-center justify-center gap-space-xs rounded-full px-space-sm font-label-md text-label-md whitespace-nowrap tabular-nums ${PRESS}`;
export const CHOICE_STYLE = {
  on: `${CHOICE} bg-on-surface text-inverse-on-surface`,
  off: `${CHOICE} bg-surface-container text-on-surface hover:bg-surface-container-high`,
  locked: `${CHOICE} bg-surface-container-low text-on-surface-variant`,
} as const;

/** Button looks, shared with links that should read as buttons. */
export const BUTTON_STYLE = {
  primary: `${BASE} bg-primary text-on-primary hover:bg-primary-strong`,
  secondary: `${BASE} bg-surface-container-lowest text-on-surface shadow-[inset_0_0_0_1.5px_var(--color-outline-variant)] hover:bg-surface-container hover:shadow-[inset_0_0_0_1.5px_var(--color-outline)]`,
  danger: `${BASE} bg-error text-on-primary hover:brightness-90`,
  "danger-outline": `${BASE} bg-error-container text-on-error-container hover:bg-error hover:text-on-primary`,
  "danger-text": "self-start font-label-lg text-label-lg text-error underline-offset-4 hover:underline",
} as const;
