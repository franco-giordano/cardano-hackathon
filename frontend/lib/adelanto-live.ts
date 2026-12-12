import { linearVested } from "cardano-hackathon-off-chain/math";

export type RedAdelanto = {
  nombre: string;
  networkId: number;
  billeteraLocal: string | null;
};

/**
 * When the credits of a campaign vest, as the Linear Vesting validator counts
 * it: nothing up to `inicio`, everything from `fin` on, and a straight line
 * between. Both are POSIX milliseconds.
 */
export type Liberacion = { inicio: number; fin: number };

export type CampanaEnRed = {
  id: string;
  comercio: string;
  barrio: string;
  proposito: string;
  foto: string | null;
  fotoAlt: string;
  estado: "fundraising" | "settled" | "cancelled";
  meta: string;
  recaudado: string;
  tasaBps: string;
  comisionBps: string;
  cierre: number;
  /** When the campaign was settled; null while it is open or once cancelled. */
  liquidada: number | null;
  ahora: number;
  /**
   * How the credits of every contribution vest. Exact once the campaign is
   * settled. Until then it counts from the deadline, the earliest the
   * campaign can settle, so its dates are the earliest possible ones.
   */
  liberacion: Liberacion;
  depositoRecibo: string;
  aporteDisponible: boolean;
  recibos: ReciboEnRed[];
  saldo: string;
  esComercio: boolean;
};

/**
 * One contribution of the connected wallet. While the campaign raises funds
 * it is the receipt. The settlement burns the receipt and locks its credits
 * in a vesting output, and from then on it is that output, until the wallet
 * has claimed everything and the output leaves the chain.
 */
export type ReciboEnRed = {
  /** The receipt, or the vesting output a claim spends. It changes with every partial claim. */
  ref: string;
  principal: string;
  /** Everything the contribution gives, bonus included. */
  creditos: string;
  /** What the wallet already claimed. */
  recibidos: string;
  /** What is still locked, vested or not. */
  pendientes: string;
  /** What a claim would bring right now. */
  disponibles: string;
};

export type CatalogoAdelanto = {
  red: RedAdelanto;
  campanas: CampanaEnRed[];
};

export type OperacionAdelanto = "contribute" | "settle" | "claim" | "redeem";

export type FirmaAdelanto = {
  id: string;
  cbor: string;
  red: RedAdelanto;
  operacion: OperacionAdelanto | "open";
  comercio: string;
  monto?: string;
};

export type EnvioAdelanto = {
  hash: string;
  estado: "submitted" | "awaiting-merchant";
  campana?: string;
};

export function adaEntera(cantidad: bigint): bigint {
  return cantidad * 1_000_000n;
}

const enteros = new Intl.NumberFormat("es-AR");

export function leerUnidades(texto: string): bigint {
  const monto = /^(\d{1,9})(?:,(\d{0,6}))?$/.exec(texto.trim().replace(/\./g, ""));
  if (!monto) return 0n;
  return adaEntera(BigInt(monto[1])) + BigInt((monto[2] ?? "").padEnd(6, "0"));
}

export function mostrarAda(lovelace: string | bigint, decimales?: number): string {
  return `${mostrarCreditos(lovelace, decimales)} ADA`;
}

/**
 * An amount in atomic units as "1.234,5". It is exact unless `decimales` asks
 * for fewer than six places; then it is cut, never rounded up, so a summary
 * does not show more than there is.
 */
export function mostrarCreditos(unidades: string | bigint, decimales = 6): string {
  const monto = BigInt(unidades);
  const fraccion = (monto % 1_000_000n).toString().padStart(6, "0").slice(0, decimales).replace(/0+$/, "");
  return enteros.format(monto / 1_000_000n) + (fraccion ? `,${fraccion}` : "");
}

// The 24-hour clock is asked for by name: some browsers write es-AR times on
// a 12-hour clock, and a deadline at "9:38" would not say which half of the day.
const FECHA = {
  day: "numeric", month: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
} as const;
const fecha = new Intl.DateTimeFormat("es-AR", FECHA);

/** A moment on chain as a date and a time: "12/12/2026, 21:38". */
export function mostrarFecha(ms: number): string {
  return fecha.format(ms);
}

const dia = new Intl.DateTimeFormat("es-AR", { day: "numeric", month: "numeric", year: "numeric" });
const diaCorto = new Intl.DateTimeFormat("es-AR", { day: "numeric", month: "numeric" });

/** A day: "12/12/2026", or "12/12" where the year is plain from what surrounds it. */
export function mostrarDia(ms: number, corto = false): string {
  return (corto ? diaCorto : dia).format(ms);
}

/** One amount added over all the receipts a wallet holds in a campaign. */
export function sumarRecibos(
  recibos: ReciboEnRed[], campo: "principal" | "creditos" | "recibidos" | "pendientes" | "disponibles",
): bigint {
  return recibos.reduce((total, recibo) => total + BigInt(recibo[campo]), 0n);
}

const DIA = 86_400_000;

/** The first instant of the day a moment falls on, in the browser's time zone. */
function inicioDelDia(ms: number, corrido = 0): number {
  const fecha = new Date(ms);
  return new Date(fecha.getFullYear(), fecha.getMonth(), fecha.getDate() + corrido).getTime();
}

/** The last instant of the day a moment falls on. */
export function finDelDia(ms: number): number {
  return inicioDelDia(ms, 1) - 1;
}

/**
 * What a schedule has vested by `en` of the credits of several contributions.
 * Each one is cut on its own, as its vesting output is on chain, so the sum
 * is what the wallet can really hold by then.
 */
export function habilitados(creditos: (string | bigint)[], liberacion: Liberacion, en: number): bigint {
  return creditos.reduce<bigint>(
    (total, monto) => total + linearVested(BigInt(monto), liberacion.inicio, liberacion.fin, en), 0n,
  );
}

/** What a schedule has unlocked once a day is over. */
export type CreditosDelDia = {
  /** The day's first instant and the next day's, in the browser's time zone. */
  desde: number;
  hasta: number;
  creditos: bigint;
};

/**
 * The credits a schedule has vested by the end of each day, from the day
 * before it starts, which ends with none, to the day it vests the last of
 * them. It is by day although the schedule moves every millisecond: what a
 * person asks is what they will have when the day is over. Days are counted
 * on the calendar, so one with a clock change still ends at midnight. Empty
 * only for a schedule too long to draw day by day.
 */
export function creditosPorDia(creditos: (string | bigint)[], liberacion: Liberacion): CreditosDelDia[] {
  const { inicio, fin } = liberacion;
  const dias: CreditosDelDia[] = [];
  for (let i = -1; inicioDelDia(inicio, i) <= fin; i++) {
    if (dias.length > 1100) return [];
    const hasta = inicioDelDia(inicio, i + 1);
    dias.push({ desde: inicioDelDia(inicio, i), hasta, creditos: habilitados(creditos, liberacion, hasta - 1) });
  }
  return dias;
}

/**
 * The pace at which `total` credits vest, in one sentence, with the amounts
 * cut to `decimales`: "Unos 0,22 créditos por día, del 12/12/2026 al 5/2/2027."
 */
export function describirRitmo(total: bigint, liberacion: Liberacion, decimales?: number): string {
  const { inicio, fin } = liberacion;
  if (inicioDelDia(inicio) === inicioDelDia(fin)) return `Todo se habilita el ${mostrarDia(inicio)}.`;
  // A schedule shorter than a day that crosses midnight has no day with more
  // than everything.
  const porDia = (total * BigInt(DIA)) / BigInt(fin - inicio);
  return `Unos ${mostrarCreditos(porDia < total ? porDia : total, decimales)} créditos por día, ` +
    `del ${mostrarDia(inicio)} al ${mostrarDia(fin)}.`;
}

/**
 * What to say next to a schedule while the campaign is not settled: its dates
 * count from the close and move if the campaign settles later.
 */
export const FECHAS_ESTIMADAS =
  "Fechas estimadas: cuentan desde el cierre de la campaña y quedan fijas cuando se liquida.";

/** How long a schedule lasts, as "8 semanas" or "10 días"; null when it fits in a day. */
export function duracion(liberacion: Liberacion): string | null {
  const dias = Math.round((liberacion.fin - liberacion.inicio) / DIA);
  if (dias < 1) return null;
  if (dias % 7 === 0) return dias === 7 ? "1 semana" : `${dias / 7} semanas`;
  return dias === 1 ? "1 día" : `${dias} días`;
}

/** Past its deadline and not settled yet: anyone can settle it. */
export function listaParaLiquidar(campana: CampanaEnRed): boolean {
  return campana.estado === "fundraising" && campana.ahora >= campana.cierre;
}

/**
 * The catalogue in two lists. A campaign stays open until it is settled or
 * cancelled, even past its deadline. The closed ones go from the latest to the
 * oldest: by settlement time, or by deadline for a cancelled one, which
 * records no time of its own.
 */
export function separarCampanas(campanas: CampanaEnRed[]) {
  const termino = (campana: CampanaEnRed) => campana.liquidada ?? campana.cierre;
  return {
    abiertas: campanas.filter((campana) => campana.estado === "fundraising"),
    cerradas: campanas
      .filter((campana) => campana.estado !== "fundraising")
      .sort((a, b) => termino(b) - termino(a)),
  };
}

export async function adelantoApi<T>(url = "", datos?: unknown, signal?: AbortSignal): Promise<T> {
  const respuesta = await fetch(`/api/adelanto${url}`, {
    cache: "no-store",
    signal,
    ...(datos === undefined ? {} : {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(datos),
    }),
  });
  const json = await respuesta.json();
  if (!respuesta.ok) throw new Error(json.error ?? "No se pudo consultar la red.");
  return json;
}
