import type { Verificacion } from "./reputacion";

// DEMO DATA. The screens read each campaign's state from chain: its goal, what
// it raised, its deliveries and the buyers' credits (see adelanto-server.ts).
// What stays here is what the chain does not carry about the seed shops of
// seed/campanas.json: how each one is presented, for a campaign published
// without a `presentacion` of its own, and the checks each one has passed,
// which the reputation screens demonstrate. The shops are made up, and so are
// their checks.

/**
 * The protocol fee of the demo, taken once when a campaign is settled: 4 %.
 * The web writes it into the Settings it launches to open a campaign on the
 * devnet, so the form can quote it before the campaign exists. Once a campaign
 * is open the screens show the fee in its terms on chain, which may differ on
 * a network where the platform launched Settings with another fee.
 */
export const COMISION_BPS = 400n;

type Campana = {
  /** The campaign's id on chain, as in seed/campanas.json. */
  id: string;
  comercio: string;
  barrio: string;
  /** What the money is for, as the shop would say it. */
  proposito: string;
  /** A photo under /public, or null when the shop has none. */
  foto: string | null;
  fotoAlt: string;
  /** The checks the shop has passed; its level follows from them. */
  verificaciones: Verificacion[];
};

const IDENTIDAD_COMPLETA: Verificacion[] = [
  "cuit",
  "titular",
  "responsable",
  "local",
  "redes",
];

const CAMPANAS: Campana[] = [
  {
    id: "cafe-lo-de-marta",
    comercio: "Café Lo de Marta",
    barrio: "Palermo",
    proposito: "Para comprar una máquina de espresso nueva",
    foto: "/comercios/cafe-lo-de-marta.jpg",
    fotoAlt: "El salón de Café Lo de Marta, con la barra de madera y las medialunas",
    verificaciones: [...IDENTIDAD_COMPLETA, "resenas"],
  },
  {
    id: "panaderia-la-espiga",
    comercio: "Panadería La Espiga",
    barrio: "Villa Crespo",
    proposito: "Para cambiar el horno",
    foto: "/comercios/panaderia-la-espiga.jpg",
    fotoAlt: "El mostrador de Panadería La Espiga, lleno de pan y facturas",
    verificaciones: ["cuit", "titular"],
  },
  {
    id: "gimnasio-barrio-fuerte",
    comercio: "Gimnasio Barrio Fuerte",
    barrio: "Chacarita",
    proposito: "Para renovar las máquinas",
    foto: "/comercios/gimnasio-barrio-fuerte.jpg",
    fotoAlt: "La sala de pesas de Gimnasio Barrio Fuerte",
    verificaciones: [...IDENTIDAD_COMPLETA, "resenas", "antiguedad", "cumplimiento"],
  },
  {
    id: "libreria-el-gato-negro",
    comercio: "Librería El Gato Negro",
    barrio: "Almagro",
    proposito: "Para ampliar el local",
    foto: "/comercios/libreria-el-gato-negro.jpg",
    fotoAlt: "Las estanterías de Librería El Gato Negro, del piso al techo",
    verificaciones: ["cuit", "titular", "local", "resenas"],
  },
  {
    id: "pizzeria-la-nonna",
    comercio: "Pizzería La Nonna",
    barrio: "Boedo",
    proposito: "Para sumar un horno a leña",
    foto: "/comercios/pizzeria-la-nonna.jpg",
    fotoAlt: "El pizzero de Pizzería La Nonna saca una pizza del horno a leña, junto al mostrador de mármol",
    verificaciones: ["cuit"],
  },
  {
    id: "heladeria-don-tito",
    comercio: "Heladería Don Tito",
    barrio: "Caballito",
    proposito: "Para una cámara de frío más grande",
    foto: "/comercios/heladeria-don-tito.jpg",
    fotoAlt: "El mostrador de Heladería Don Tito, donde sirven un cucurucho a un abuelo y su nieta",
    verificaciones: ["cuit", "titular", "local", "resenas"],
  },
];

/** The shop of whoever is using "Mi comercio", until it comes from the wallet. */
export const MI_COMERCIO = "libreria-el-gato-negro";

export function buscarCampana(id: string): Campana | undefined {
  return CAMPANAS.find((c) => c.id === id);
}

/** "8 entregas, una por semana" */
export function describirEntregas({
  cantidad,
  cadaSemanas,
}: {
  cantidad: number;
  cadaSemanas: number;
}): string {
  const ritmo = cadaSemanas === 1 ? "una por semana" : `una cada ${cadaSemanas} semanas`;
  return `${cantidad} entregas, ${ritmo}`;
}
