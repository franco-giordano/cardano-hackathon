export type RedAdelanto = {
  nombre: string;
  networkId: number;
  billeteraLocal: string | null;
};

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
  cantidadEntregas: number;
  intervaloMs: number;
  demoraInicialMs: number;
  depositoRecibo: string;
  aporteDisponible: boolean;
  recibos: ReciboEnRed[];
  saldo: string;
  esComercio: boolean;
};

export type EntregaEnRed = {
  /** Exact once the campaign is settled; until then, counted from its close. */
  fecha: number;
  creditos: string;
  estado: "entregada" | "disponible" | "pendiente";
};

/** One contribution of the connected wallet, with the credits it still owes. */
export type ReciboEnRed = {
  ref: string;
  principal: string;
  /** Everything the receipt delivers, bonus included. */
  creditos: string;
  recibidos: string;
  pendientes: string;
  disponibles: string;
  entregas: EntregaEnRed[];
};

export type CatalogoAdelanto = {
  red: RedAdelanto;
  campanas: CampanaEnRed[];
};

export type OperacionAdelanto = "contribute" | "settle" | "deliver" | "redeem";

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
// a 12-hour clock, and a delivery at "9:38" would not say which half of the day.
const FECHA = {
  day: "numeric", month: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
} as const;
const fechaCorta = new Intl.DateTimeFormat("es-AR", FECHA);
const fechaConSegundos = new Intl.DateTimeFormat("es-AR", { ...FECHA, second: "2-digit" });

/**
 * A moment on chain as a date and a time: "12/12/2026, 21:38". The devnet
 * campaigns deliver seconds apart, so a schedule that tight shows the seconds
 * too.
 */
export function mostrarFecha(ms: number, conSegundos = false): string {
  return (conSegundos ? fechaConSegundos : fechaCorta).format(ms);
}

const dia = new Intl.DateTimeFormat("es-AR", { day: "numeric", month: "numeric", year: "numeric" });
const diaCorto = new Intl.DateTimeFormat("es-AR", { day: "numeric", month: "numeric" });

/** A day: "12/12/2026", or "12/12" where the year is plain from what surrounds it. */
export function mostrarDia(ms: number, corto = false): string {
  return (corto ? diaCorto : dia).format(ms);
}

const hora = new Intl.DateTimeFormat("es-AR", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/** A time of day: "21:38". */
export function mostrarHora(ms: number): string {
  return hora.format(ms);
}

/** One amount added over all the receipts a wallet holds in a campaign. */
export function sumarRecibos(
  recibos: ReciboEnRed[], campo: "principal" | "creditos" | "recibidos" | "pendientes" | "disponibles",
): bigint {
  return recibos.reduce((total, recibo) => total + BigInt(recibo[campo]), 0n);
}

/** The first instant of the day a moment falls on, in the browser's time zone. */
function inicioDelDia(ms: number, corrido = 0): number {
  const fecha = new Date(ms);
  return new Date(fecha.getFullYear(), fecha.getMonth(), fecha.getDate() + corrido).getTime();
}

/** What a wallet gets from a campaign on one day, over all its receipts. */
export type EntregaDelDia = {
  /** The day's first instant. */
  dia: number;
  creditos: bigint;
  /** "parcial": some of it is claimed already and the rest is not. */
  estado: EntregaEnRed["estado"] | "parcial";
  /** When it unlocks, if all of it unlocks at one moment of the day. */
  momento: number | null;
};

/**
 * The deliveries of several receipts as one schedule by day: what a person
 * cares about is what each day brings, whichever receipt it comes from and
 * however many deliveries make it up.
 */
export function entregasPorDia(recibos: ReciboEnRed[]): EntregaDelDia[] {
  const dias = new Map<number, EntregaDelDia & { estados: Set<EntregaEnRed["estado"]> }>();
  for (const entrega of recibos.flatMap((recibo) => recibo.entregas)) {
    const dia = inicioDelDia(entrega.fecha);
    const anterior = dias.get(dia);
    const estados = (anterior?.estados ?? new Set()).add(entrega.estado);
    dias.set(dia, {
      dia,
      creditos: (anterior?.creditos ?? 0n) + BigInt(entrega.creditos),
      estados,
      // All of one kind keeps the kind. Otherwise what counts is whether any
      // of it is in the wallet already, and then whether any can be claimed.
      estado: estados.size === 1 ? entrega.estado : estados.has("entregada") ? "parcial" : "disponible",
      momento: !anterior || anterior.momento === entrega.fecha ? entrega.fecha : null,
    });
  }
  return [...dias.values()].sort((a, b) => a.dia - b.dia);
}

/** The credits still locked that unlock first, and the day they do. */
export function proximaEntrega(recibos: ReciboEnRed[]): { dia: number; creditos: bigint } | null {
  const pendientes = recibos.flatMap((recibo) => recibo.entregas).filter((entrega) => entrega.estado === "pendiente");
  if (pendientes.length === 0) return null;
  const dia = inicioDelDia(Math.min(...pendientes.map((entrega) => entrega.fecha)));
  return {
    dia,
    creditos: pendientes.reduce(
      (total, entrega) => inicioDelDia(entrega.fecha) === dia ? total + BigInt(entrega.creditos) : total, 0n,
    ),
  };
}

/** What a schedule has unlocked once a day is over. */
export type CreditosDelDia = {
  /** The day's first instant and the next day's, in the browser's time zone. */
  desde: number;
  hasta: number;
  creditos: bigint;
};

/**
 * The credits a schedule has unlocked by the end of each day, from the day
 * before its first delivery, which ends with none, to the day of the last
 * one. It is always by day, however close the deliveries are: what a person
 * asks is what they will have when the day is over. Days are counted on the
 * calendar, so one with a clock change still ends at midnight. Empty only for
 * a schedule with no deliveries, or one too long to draw day by day.
 */
export function creditosPorDia(entregas: { dia: number; creditos: bigint }[]): CreditosDelDia[] {
  if (entregas.length === 0) return [];
  const ultimo = entregas.at(-1)!.dia;
  const dias: CreditosDelDia[] = [];
  for (let i = -1; inicioDelDia(entregas[0].dia, i) <= ultimo; i++) {
    if (dias.length > 1100) return [];
    const hasta = inicioDelDia(entregas[0].dia, i + 1);
    dias.push({
      desde: inicioDelDia(entregas[0].dia, i),
      hasta,
      creditos: entregas.reduce((total, entrega) => entrega.dia < hasta ? total + entrega.creditos : total, 0n),
    });
  }
  return dias;
}

/** Whether a campaign's deliveries are close enough to need the seconds. */
export function entregasPorSegundos(campana: Pick<CampanaEnRed, "intervaloMs">): boolean {
  return campana.intervaloMs < 3_600_000;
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
