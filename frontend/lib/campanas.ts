import {
  creditsFor,
  failedRefund,
  merchantPayout,
  type Rate,
} from "cardano-hackathon-off-chain/math";

import type { Verificacion } from "./reputacion";

// DEMO DATA. The screens read campaigns from here until the off-chain library
// can read them from chain (one state UTxO per campaign). The shapes follow
// the campaign datum, so swapping the source should not touch the screens.
// Amounts are reference pesos, not on-chain units. The shops are made up, and
// so are the checks each one has passed.

/** Raising → Active, or Raising → Failed; no way back. */
export type Estado = "juntando" | "activa" | "fallida";

/** The protocol fee, taken once when a campaign reaches its goal: 4 %. */
export const COMISION_BPS = 400n;

/**
 * How buyers get their credits once the goal is reached: in equal parts, the
 * first one right away and then one every `cadaSemanas` weeks. The shop picks
 * both numbers.
 */
export type Entregas = { cantidad: number; cadaSemanas: number };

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
  /** The checks the shop has passed; its level follows from them. */
  verificaciones: Verificacion[];
  /** The shop's Google reviews, or null when it has none. */
  resenas: { estrellas: string; cantidad: number } | null;
  entregas: Entregas;
  /** Weeks since the campaign became active; 0 before that. */
  semanasActiva: number;
  /** Credits the buyers still hold, delivered or not (`outstanding` in the datum). */
  creditosEnCirculacion: bigint;
  estado: Estado;
};

const IDENTIDAD_COMPLETA: Verificacion[] = [
  "cuit",
  "titular",
  "responsable",
  "local",
  "redes",
];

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
    verificaciones: [...IDENTIDAD_COMPLETA, "resenas"],
    resenas: { estrellas: "4,7", cantidad: 318 },
    entregas: { cantidad: 8, cadaSemanas: 1 },
    semanasActiva: 0,
    creditosEnCirculacion: 1_675_000n,
    estado: "juntando",
  },
  {
    id: "panaderia-la-espiga",
    comercio: "Panadería La Espiga",
    barrio: "Villa Crespo",
    proposito: "Para cambiar el horno",
    foto: "/comercios/panaderia-la-espiga.jpg",
    fotoAlt: "El mostrador de Panadería La Espiga, lleno de pan y facturas",
    tasa: { num: 130n, den: 100n },
    meta: 3_500_000n,
    recaudado: 820_000n,
    diasRestantes: 21,
    compradores: 17,
    verificaciones: ["cuit", "titular"],
    resenas: { estrellas: "4,2", cantidad: 31 },
    entregas: { cantidad: 4, cadaSemanas: 2 },
    semanasActiva: 0,
    creditosEnCirculacion: 1_066_000n,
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
    verificaciones: [...IDENTIDAD_COMPLETA, "resenas", "antiguedad", "cumplimiento"],
    resenas: { estrellas: "4,8", cantidad: 640 },
    entregas: { cantidad: 6, cadaSemanas: 4 },
    semanasActiva: 10,
    creditosEnCirculacion: 3_900_000n,
    estado: "activa",
  },
  {
    id: "libreria-el-gato-negro",
    comercio: "Librería El Gato Negro",
    barrio: "Almagro",
    proposito: "Para ampliar el local",
    foto: "/comercios/libreria-el-gato-negro.jpg",
    fotoAlt: "Las estanterías de Librería El Gato Negro, del piso al techo",
    tasa: { num: 125n, den: 100n },
    meta: 1_500_000n,
    recaudado: 1_500_000n,
    diasRestantes: 0,
    compradores: 54,
    verificaciones: ["cuit", "titular", "local", "resenas"],
    resenas: { estrellas: "4,6", cantidad: 127 },
    entregas: { cantidad: 8, cadaSemanas: 1 },
    semanasActiva: 3,
    creditosEnCirculacion: 1_550_000n,
    estado: "activa",
  },
  {
    id: "pizzeria-la-nonna",
    comercio: "Pizzería La Nonna",
    barrio: "Boedo",
    proposito: "Para sumar un horno a leña",
    foto: "/comercios/pizzeria-la-nonna.jpg",
    fotoAlt: "El pizzero de Pizzería La Nonna saca una pizza del horno a leña, junto al mostrador de mármol",
    tasa: { num: 125n, den: 100n },
    meta: 2_000_000n,
    recaudado: 2_000_000n,
    diasRestantes: 0,
    compradores: 47,
    verificaciones: ["cuit"],
    resenas: null,
    entregas: { cantidad: 4, cadaSemanas: 2 },
    semanasActiva: 5,
    creditosEnCirculacion: 1_500_000n,
    estado: "activa",
  },
  {
    id: "heladeria-don-tito",
    comercio: "Heladería Don Tito",
    barrio: "Caballito",
    proposito: "Para una cámara de frío más grande",
    foto: "/comercios/heladeria-don-tito.jpg",
    fotoAlt: "El mostrador de Heladería Don Tito, donde sirven un cucurucho a un abuelo y su nieta",
    tasa: { num: 125n, den: 100n },
    meta: 1_800_000n,
    recaudado: 610_000n,
    diasRestantes: 0,
    compradores: 21,
    verificaciones: ["cuit", "titular", "local", "resenas"],
    resenas: { estrellas: "4,5", cantidad: 203 },
    entregas: { cantidad: 8, cadaSemanas: 1 },
    semanasActiva: 0,
    creditosEnCirculacion: 762_500n,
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

/** What the shop gets, all at once, when the goal is reached. */
export function pagoAlComercio(campana: Campana): bigint {
  return merchantPayout(campana.recaudado, COMISION_BPS);
}

/** "8 entregas, una por semana" */
export function describirEntregas({ cantidad, cadaSemanas }: Entregas): string {
  const ritmo = cadaSemanas === 1 ? "una por semana" : `una cada ${cadaSemanas} semanas`;
  return `${cantidad} entregas, ${ritmo}`;
}

/** "1 semana", "3 semanas" */
export function semanas(cantidad: number): string {
  return cantidad === 1 ? "1 semana" : `${cantidad} semanas`;
}

/** How many deliveries an active campaign has made so far. */
export function entregasHechas(campana: Campana): number {
  if (campana.estado !== "activa") return 0;
  const { cantidad, cadaSemanas } = campana.entregas;
  return Math.min(cantidad, Math.floor(campana.semanasActiva / cadaSemanas) + 1);
}

/** Weeks until the next delivery, or null when none is left. */
export function semanasParaProxima(campana: Campana): number | null {
  if (campana.estado !== "activa") return null;
  const { cantidad, cadaSemanas } = campana.entregas;
  if (entregasHechas(campana) >= cantidad) return null;
  return cadaSemanas - (campana.semanasActiva % cadaSemanas);
}

/** Of `creditos` bought, how many the first `hechas` deliveries hand over. */
function entregado(creditos: bigint, hechas: number, cantidad: number): bigint {
  return (creditos * BigInt(hechas)) / BigInt(cantidad);
}

/**
 * Where a batch of credits bought in a campaign stands: what has been
 * delivered so far, what is still to come, and how much the next delivery
 * brings.
 */
export function reparto(
  campana: Campana,
  creditos: bigint,
): { entregados: bigint; porEntregar: bigint; proxima: bigint } {
  const { cantidad } = campana.entregas;
  const hechas = entregasHechas(campana);
  const entregados = entregado(creditos, hechas, cantidad);
  const proxima =
    hechas < cantidad ? entregado(creditos, hechas + 1, cantidad) - entregados : 0n;
  return { entregados, porEntregar: creditos - entregados, proxima };
}

/**
 * What an active campaign's shop owes in credits: what the buyers still hold,
 * how much of it they can spend today, and how much reaches them later.
 */
export function deuda(campana: Campana): {
  enCirculacion: bigint;
  canjeables: bigint;
  porEntregar: bigint;
  proxima: bigint;
} {
  const vendidos = creditsFor(campana.recaudado, campana.tasa);
  const { entregados, porEntregar, proxima } = reparto(campana, vendidos);
  const canjeados = vendidos - campana.creditosEnCirculacion;
  return {
    enCirculacion: campana.creditosEnCirculacion,
    canjeables: entregados - canjeados,
    porEntregar,
    proxima,
  };
}

/** What one buyer bought in a campaign, and how much of it was already spent. */
export type Tenencia = { campanaId: string; creditos: bigint; canjeados: bigint };

/** The connected buyer's credits, until they are read from the wallet. */
export const MIS_TENENCIAS: Tenencia[] = [
  { campanaId: "libreria-el-gato-negro", creditos: 12_500n, canjeados: 2_500n },
  { campanaId: "cafe-lo-de-marta", creditos: 6_000n, canjeados: 0n },
  { campanaId: "pizzeria-la-nonna", creditos: 5_000n, canjeados: 1_250n },
  { campanaId: "heladeria-don-tito", creditos: 3_000n, canjeados: 0n },
];

/** What a buyer can spend today: delivered so far, minus what was spent. */
export function paraUsar(campana: Campana, tenencia: Tenencia): bigint {
  return reparto(campana, tenencia.creditos).entregados - tenencia.canjeados;
}

/** What burning `creditos` returns in a campaign that missed its goal. */
export function reembolso(campana: Campana, creditos: bigint): bigint {
  return campana.estado === "fallida" ? failedRefund(creditos, campana.tasa) : 0n;
}
