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
  ahora: number;
  cantidadEntregas: number;
  depositoRecibo: string;
  aporteDisponible: boolean;
  recibos: { ref: string; principal: string; pendientes: string; disponibles: string }[];
  saldo: string;
  esComercio: boolean;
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

export function mostrarAda(lovelace: string | bigint): string {
  return `${mostrarCreditos(lovelace)} ADA`;
}

export function mostrarCreditos(unidades: string | bigint): string {
  const monto = BigInt(unidades);
  const decimales = (monto % 1_000_000n).toString().padStart(6, "0").replace(/0+$/, "");
  return enteros.format(monto / 1_000_000n) + (decimales ? `,${decimales}` : "");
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
