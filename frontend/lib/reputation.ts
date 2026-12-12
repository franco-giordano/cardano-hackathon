// A shop's reputation and what it costs. The checks happen off chain; what
// they change is the price of the money: the less is known about a shop, the
// more extra it has to give the people who fund it.

/** From least to most trusted. */
export type Level = "new" | "verified" | "trusted";

export const LEVELS: Level[] = ["new", "verified", "trusted"];

export const LEVEL_NAME: Record<Level, string> = {
  new: "Nuevo",
  verified: "Verificado",
  trusted: "De confianza",
};

/** Who the shop is: enough of these makes it "verified". */
const IDENTITY = [
  {
    key: "taxId",
    title: "CUIT registrado",
    detail: "El comercio está inscripto y el CUIT coincide con su nombre.",
  },
  {
    key: "owner",
    title: "Dueño identificado",
    detail: "Se sabe quién es la persona detrás del comercio.",
  },
  {
    key: "contact",
    title: "Responsable para reclamos",
    detail: "Hay alguien con nombre y contacto a quien reclamarle.",
  },
  {
    key: "premises",
    title: "Local confirmado",
    detail: "La dirección existe y el comercio funciona ahí.",
  },
  {
    key: "socials",
    title: "Presencia en redes",
    detail: "Tiene cuentas activas que coinciden con el comercio.",
  },
] as const;

/** How the shop has behaved: all of these on top makes it "trusted". */
const TRACK_RECORD = [
  {
    key: "reviews",
    title: "Buenas reseñas",
    detail: "Más de 4 estrellas en Google, con al menos 50 reseñas.",
  },
  {
    key: "tenure",
    title: "Un año en Adelanto",
    detail: "Se cumple sola cuando el comercio lleva un año en la aplicación.",
  },
  {
    key: "fulfilled",
    title: "Una campaña cumplida",
    detail: "Terminó una campaña y les cumplió los canjes a sus clientes.",
  },
] as const;

export type CheckKey =
  | (typeof IDENTITY)[number]["key"]
  | (typeof TRACK_RECORD)[number]["key"];

export type Check = { key: CheckKey; title: string; detail: string };

export const CHECK_GROUPS: { name: string; checks: readonly Check[] }[] = [
  { name: "Quién es el comercio", checks: IDENTITY },
  { name: "Cómo le fue hasta ahora", checks: TRACK_RECORD },
];

/** Every check a shop needs to have passed to be at `level`. */
function requirements(level: Level): readonly Check[] {
  if (level === "new") return [];
  if (level === "verified") return IDENTITY;
  return [...IDENTITY, ...TRACK_RECORD];
}

/** The checks a shop still has to pass to reach `level`. */
export function missingChecks(level: Level, passed: readonly CheckKey[]): Check[] {
  return requirements(level).filter((check) => !passed.includes(check.key));
}

/** The highest level whose checks the shop has all passed. */
export function levelOf(passed: readonly CheckKey[]): Level {
  return [...LEVELS].reverse().find((level) => missingChecks(level, passed).length === 0)!;
}

export function reaches(level: Level, required: Level): boolean {
  return LEVELS.indexOf(level) >= LEVELS.indexOf(required);
}

/**
 * The least extra a shop of each level has to give, in basis points of what
 * the buyer pays (2500 is 25 %). A shop may always give more.
 */
export const MIN_EXTRA_BPS: Record<Level, bigint> = {
  new: 2_500n,
  verified: 1_500n,
  trusted: 1_000n,
};

/** The lowest level allowed to give `extraBps`, or undefined if none is. */
export function levelForExtra(extraBps: bigint): Level | undefined {
  return LEVELS.find((level) => extraBps >= MIN_EXTRA_BPS[level]);
}
