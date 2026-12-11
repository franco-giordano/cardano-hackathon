import {
  failedRefund,
  frozenRefund,
  type Rate,
  vestingTotal,
} from "cardano-hackathon-off-chain/math";

// DEMO DATA. The screens read campaigns from here until the off-chain library
// can read them from chain (one state UTxO per campaign). The shapes follow
// the campaign datum, so swapping the source should not touch the screens.
// Amounts are reference pesos, not on-chain units.

/** Raising → Active → Frozen, or Raising → Failed; no way back. */
export type Estado = "juntando" | "activa" | "congelada" | "fallida";

/** The protocol fee, taken once when a campaign reaches its goal: 4 %. */
export const COMISION_BPS = 400n;

export type Campana = {
  id: string;
  comercio: string;
  barrio: string;
  /** What the money is for, as the shop would say it. */
  proposito: string;
  /** A photo under /public, or null when the shop has none. */
  foto: string | null;
  fotoAlt: string;
  /** Credits per peso paid: 125/100 is a 25 % bonus. */
  tasa: Rate;
  meta: bigint;
  recaudado: bigint;
  /** Days until the raise closes; 0 once it has. */
  diasRestantes: number;
  compradores: number;
  /** Months over which the money is released to the shop. */
  mesesLiberacion: number;
  /** Months already released, once active. */
  mesesTranscurridos: number;
  /** What the shop has already collected of the released money. */
  cobrado: bigint;
  /** Credits the buyers still hold (`outstanding` in the datum). */
  creditosEnCirculacion: bigint;
  /** Refund pool of a frozen campaign (`pool` in the datum). */
  pozo: bigint;
  estado: Estado;
};

const SIN_MOVIMIENTOS = { mesesTranscurridos: 0, cobrado: 0n, pozo: 0n };

export const CAMPANAS: Campana[] = [
  {
    id: "cafe-lo-de-marta",
    comercio: "Café Lo de Marta",
    barrio: "Palermo",
    proposito: "Para comprar una máquina de espresso nueva",
    foto: "/comercios/cafe-lo-de-marta.jpg",
    fotoAlt: "El salón de Café Lo de Marta, con la barra de madera y las medialunas",
    tasa: { num: 125n, den: 100n },
    meta: 2_000_000n,
    recaudado: 1_340_000n,
    diasRestantes: 12,
    compradores: 38,
    mesesLiberacion: 12,
    creditosEnCirculacion: 1_675_000n,
    ...SIN_MOVIMIENTOS,
    estado: "juntando",
  },
  {
    id: "panaderia-la-espiga",
    comercio: "Panadería La Espiga",
    barrio: "Villa Crespo",
    proposito: "Para cambiar el horno",
    foto: "/comercios/panaderia-la-espiga.jpg",
    fotoAlt: "El mostrador de Panadería La Espiga, lleno de pan y facturas",
    tasa: { num: 120n, den: 100n },
    meta: 3_500_000n,
    recaudado: 820_000n,
    diasRestantes: 21,
    compradores: 17,
    mesesLiberacion: 12,
    creditosEnCirculacion: 984_000n,
    ...SIN_MOVIMIENTOS,
    estado: "juntando",
  },
  {
    id: "gimnasio-barrio-fuerte",
    comercio: "Gimnasio Barrio Fuerte",
    barrio: "Chacarita",
    proposito: "Para renovar las máquinas",
    foto: "/comercios/gimnasio-barrio-fuerte.jpg",
    fotoAlt: "La sala de pesas de Gimnasio Barrio Fuerte",
    tasa: { num: 115n, den: 100n },
    meta: 5_000_000n,
    recaudado: 5_000_000n,
    diasRestantes: 0,
    compradores: 92,
    mesesLiberacion: 12,
    mesesTranscurridos: 6,
    cobrado: 2_400_000n,
    creditosEnCirculacion: 3_900_000n,
    pozo: 0n,
    estado: "activa",
  },
  {
    id: "libreria-el-gato-negro",
    comercio: "Librería El Gato Negro",
    barrio: "Almagro",
    proposito: "Para ampliar el local",
    foto: "/comercios/libreria-el-gato-negro.jpg",
    fotoAlt: "Las estanterías de Librería El Gato Negro, del piso al techo",
    tasa: { num: 120n, den: 100n },
    meta: 1_500_000n,
    recaudado: 1_500_000n,
    diasRestantes: 0,
    compradores: 54,
    mesesLiberacion: 12,
    mesesTranscurridos: 4,
    cobrado: 360_000n,
    creditosEnCirculacion: 1_550_000n,
    pozo: 0n,
    estado: "activa",
  },
  {
    id: "pizzeria-la-nonna",
    comercio: "Pizzería La Nonna",
    barrio: "Boedo",
    proposito: "Para sumar un horno a leña",
    foto: null,
    fotoAlt: "",
    tasa: { num: 125n, den: 100n },
    meta: 2_000_000n,
    recaudado: 2_000_000n,
    diasRestantes: 0,
    compradores: 47,
    mesesLiberacion: 12,
    mesesTranscurridos: 8,
    cobrado: 800_000n,
    creditosEnCirculacion: 1_500_000n,
    pozo: 480_000n,
    estado: "congelada",
  },
  {
    id: "heladeria-don-tito",
    comercio: "Heladería Don Tito",
    barrio: "Caballito",
    proposito: "Para una cámara de frío más grande",
    foto: null,
    fotoAlt: "",
    tasa: { num: 125n, den: 100n },
    meta: 1_800_000n,
    recaudado: 610_000n,
    diasRestantes: 0,
    compradores: 21,
    mesesLiberacion: 12,
    creditosEnCirculacion: 762_500n,
    ...SIN_MOVIMIENTOS,
    estado: "fallida",
  },
];

/** The shop of whoever is using "Mi comercio", until it comes from the wallet. */
export const MI_COMERCIO = "libreria-el-gato-negro";

export function buscarCampana(id: string): Campana | undefined {
  return CAMPANAS.find((c) => c.id === id);
}

/** How far the raise is, as a whole percentage capped at 100. */
export function porcentajeRecaudado(campana: Campana): number {
  if (campana.meta <= 0n) return 0;
  const porcentaje = Number((campana.recaudado * 100n) / campana.meta);
  return Math.min(porcentaje, 100);
}

/**
 * Where the raised money of an active or frozen campaign stands: what went
 * into the release schedule, how much of it has been released so far, how much
 * is still locked, and what the shop can collect right now.
 */
export function liberacion(campana: Campana): {
  total: bigint;
  liberado: bigint;
  faltaLiberar: bigint;
  paraCobrar: bigint;
  /** Released share, 0 to 100. */
  porcentaje: number;
} {
  const total = vestingTotal(campana.recaudado, COMISION_BPS);
  const meses = BigInt(Math.min(campana.mesesTranscurridos, campana.mesesLiberacion));
  const liberado = (total * meses) / BigInt(campana.mesesLiberacion);
  const paraCobrar = liberado > campana.cobrado ? liberado - campana.cobrado : 0n;
  return {
    total,
    liberado,
    faltaLiberar: total - liberado,
    paraCobrar,
    porcentaje: total === 0n ? 0 : Number((liberado * 100n) / total),
  };
}

/** Credits one buyer holds in a campaign. */
export type Tenencia = { campanaId: string; creditos: bigint };

/** The connected buyer's credits, until they are read from the wallet. */
export const MIS_TENENCIAS: Tenencia[] = [
  { campanaId: "libreria-el-gato-negro", creditos: 12_500n },
  { campanaId: "cafe-lo-de-marta", creditos: 6_000n },
  { campanaId: "pizzeria-la-nonna", creditos: 5_000n },
  { campanaId: "heladeria-don-tito", creditos: 3_000n },
];

/** What burning `creditos` returns today, in a frozen or failed campaign. */
export function reembolso(campana: Campana, creditos: bigint): bigint {
  if (campana.estado === "fallida") return failedRefund(creditos, campana.tasa);
  if (campana.estado === "congelada") {
    return frozenRefund(creditos, campana.pozo, campana.creditosEnCirculacion);
  }
  return 0n;
}
