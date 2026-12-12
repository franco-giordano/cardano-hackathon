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
const horaConSegundos = new Intl.DateTimeFormat("es-AR", {
  hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
});

/** A time of day: "21:38", or "21:38:10". */
export function mostrarHora(ms: number, conSegundos = false): string {
  return (conSegundos ? horaConSegundos : hora).format(ms);
}

/** One row of a wallet's schedule in a campaign, over all its receipts. */
export type EntregaCombinada = {
  fecha: number;
  creditos: bigint;
  /** "parcial": unlocked, and claimed from some of the receipts only. */
  estado: EntregaEnRed["estado"] | "parcial";
};

/**
 * The deliveries of several receipts as one schedule. Receipts of the same
 * campaign unlock at the same moments, so each moment becomes one delivery
 * with the credits of all of them.
 */
export function combinarEntregas(recibos: ReciboEnRed[]): EntregaCombinada[] {
  const porFecha = new Map<number, EntregaCombinada>();
  for (const entrega of recibos.flatMap((recibo) => recibo.entregas)) {
    const anterior = porFecha.get(entrega.fecha);
    porFecha.set(entrega.fecha, {
      fecha: entrega.fecha,
      creditos: (anterior?.creditos ?? 0n) + BigInt(entrega.creditos),
      estado: !anterior || anterior.estado === entrega.estado ? entrega.estado : "parcial",
    });
  }
  return [...porFecha.values()].sort((a, b) => a.fecha - b.fecha);
}

/** The step a schedule is read at: days for a real campaign, less on a devnet. */
export type Periodo = "dia" | "hora" | "minuto" | "segundo";

const DURACION: Record<Exclude<Periodo, "dia">, number> = { hora: 3_600_000, minuto: 60_000, segundo: 1_000 };

/** What a schedule has unlocked once each period is over. */
export type CreditosEnElTiempo = {
  periodo: Periodo;
  /** Consecutive periods: each one's first instant, the next one's, and the credits unlocked by then. */
  tramos: { desde: number; hasta: number; creditos: bigint }[];
};

/**
 * The credits a schedule has unlocked by the end of each period, from the
 * period before its first delivery, which ends with none, to the one of the
 * last. The period is the day when the deliveries span one or more. A devnet
 * campaign that delivers within hours, minutes or seconds is read at that
 * step, so it draws too. Null when every delivery comes at once, or when the
 * schedule is too long to draw day by day.
 */
export function creditosEnElTiempo(entregas: { fecha: number; creditos: bigint }[]): CreditosEnElTiempo | null {
  if (entregas.length === 0) return null;
  const primera = entregas[0].fecha;
  const ultima = entregas.at(-1)!.fecha;
  const lapso = ultima - primera;
  const periodo: Periodo | undefined = lapso >= 86_400_000 ? "dia" :
    (["hora", "minuto", "segundo"] as const).find((candidato) => lapso >= 2 * DURACION[candidato]);
  if (!periodo) return null;

  // Days are counted on the calendar, in the browser's time zone, so one with
  // a clock change still ends at midnight. The rest are plain multiples.
  const dia = new Date(primera);
  const inicio = periodo === "dia"
    ? (i: number) => new Date(dia.getFullYear(), dia.getMonth(), dia.getDate() + i).getTime()
    : (i: number) => (Math.floor(primera / DURACION[periodo]) + i) * DURACION[periodo];
  const tramos: CreditosEnElTiempo["tramos"] = [];
  for (let i = -1; inicio(i) <= ultima; i++) {
    if (tramos.length > 1100) return null;
    const hasta = inicio(i + 1);
    tramos.push({
      desde: inicio(i),
      hasta,
      creditos: entregas.reduce((total, entrega) => entrega.fecha < hasta ? total + entrega.creditos : total, 0n),
    });
  }
  return { periodo, tramos };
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
