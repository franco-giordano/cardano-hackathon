// A shop's reputation and what it costs. The checks happen off chain; what
// they change is the price of the money: the less is known about a shop, the
// more extra it has to give the people who fund it.

/** From least to most trusted. */
export type Nivel = "nuevo" | "verificado" | "confianza";

export const NIVELES: Nivel[] = ["nuevo", "verificado", "confianza"];

export const NOMBRE_NIVEL: Record<Nivel, string> = {
  nuevo: "Nuevo",
  verificado: "Verificado",
  confianza: "De confianza",
};

/** Who the shop is: enough of these makes it "verificado". */
const IDENTIDAD = [
  {
    clave: "cuit",
    titulo: "CUIT registrado",
    detalle: "El comercio está inscripto y el CUIT coincide con su nombre.",
  },
  {
    clave: "titular",
    titulo: "Dueño identificado",
    detalle: "Se sabe quién es la persona detrás del comercio.",
  },
  {
    clave: "responsable",
    titulo: "Responsable para reclamos",
    detalle: "Hay alguien con nombre y contacto a quien reclamarle.",
  },
  {
    clave: "local",
    titulo: "Local confirmado",
    detalle: "La dirección existe y el comercio funciona ahí.",
  },
  {
    clave: "redes",
    titulo: "Presencia en redes",
    detalle: "Tiene cuentas activas que coinciden con el comercio.",
  },
] as const;

/** How the shop has behaved: all of these on top makes it "confianza". */
const HISTORIAL = [
  {
    clave: "resenas",
    titulo: "Buenas reseñas",
    detalle: "Más de 4 estrellas en Google, con al menos 50 reseñas.",
  },
  {
    clave: "antiguedad",
    titulo: "Un año en Adelanto",
    detalle: "Se cumple sola cuando el comercio lleva un año en la aplicación.",
  },
  {
    clave: "cumplimiento",
    titulo: "Una campaña cumplida",
    detalle: "Terminó una campaña y les cumplió los canjes a sus clientes.",
  },
] as const;

export type Verificacion =
  | (typeof IDENTIDAD)[number]["clave"]
  | (typeof HISTORIAL)[number]["clave"];

export type Chequeo = { clave: Verificacion; titulo: string; detalle: string };

export const GRUPOS: { nombre: string; chequeos: readonly Chequeo[] }[] = [
  { nombre: "Quién es el comercio", chequeos: IDENTIDAD },
  { nombre: "Cómo le fue hasta ahora", chequeos: HISTORIAL },
];

/** Every check a shop needs to have passed to be at `nivel`. */
function requisitos(nivel: Nivel): readonly Chequeo[] {
  if (nivel === "nuevo") return [];
  if (nivel === "verificado") return IDENTIDAD;
  return [...IDENTIDAD, ...HISTORIAL];
}

/** The checks a shop still has to pass to reach `nivel`. */
export function faltantes(nivel: Nivel, hechas: readonly Verificacion[]): Chequeo[] {
  return requisitos(nivel).filter((chequeo) => !hechas.includes(chequeo.clave));
}

/** The highest level whose checks the shop has all passed. */
export function nivelDe(hechas: readonly Verificacion[]): Nivel {
  return [...NIVELES].reverse().find((nivel) => faltantes(nivel, hechas).length === 0)!;
}

export function alcanza(nivel: Nivel, requerido: Nivel): boolean {
  return NIVELES.indexOf(nivel) >= NIVELES.indexOf(requerido);
}

/**
 * The least extra a shop of each level has to give, in basis points of what
 * the buyer pays (2500 is 25 %). A shop may always give more.
 */
export const EXTRA_MINIMO_BPS: Record<Nivel, bigint> = {
  nuevo: 2_500n,
  verificado: 1_500n,
  confianza: 1_000n,
};

/** The lowest level allowed to give `extraBps`, or undefined if none is. */
export function nivelParaExtra(extraBps: bigint): Nivel | undefined {
  return NIVELES.find((nivel) => extraBps >= EXTRA_MINIMO_BPS[nivel]);
}
