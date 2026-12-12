import type { CheckKey } from "./reputation";

// DEMO DATA. The screens read each campaign's state from chain: its goal, what
// it raised, how its credits vest and what each buyer holds (see adelanto-server.ts).
// What stays here is what the chain does not carry about the seed shops of
// seed/campaigns.json: how each one is presented, for a campaign published
// without a `presentation` of its own, and the checks each one has passed,
// which the reputation screens demonstrate. The shops are made up, and so are
// their checks.

/**
 * The protocol fee of the demo, taken once when a campaign is settled: 4 %.
 * The web writes it into the Settings it launches to open a campaign on the
 * devnet, so the form can quote it before the campaign exists. Once a campaign
 * is open the screens show the fee in its terms on chain, which may differ on
 * a network where the platform launched Settings with another fee.
 */
export const FEE_BPS = 400n;

type Campaign = {
  /** The campaign's id on chain, as in seed/campaigns.json. */
  id: string;
  shop: string;
  neighborhood: string;
  /** What the money is for, as the shop would say it. */
  purpose: string;
  /** The seed image reference used when importing this shop. */
  photo: string | null;
  photoAlt: string;
  /** The checks the shop has passed; its level follows from them. */
  checks: CheckKey[];
};

const FULL_IDENTITY: CheckKey[] = [
  "taxId",
  "owner",
  "contact",
  "premises",
  "socials",
];

const CAMPAIGNS: Campaign[] = [
  {
    id: "cafe-lo-de-marta",
    shop: "Café Lo de Marta",
    neighborhood: "Palermo",
    purpose: "Para comprar una máquina de espresso nueva",
    photo: "/shops/cafe-lo-de-marta.jpg",
    photoAlt: "El salón de Café Lo de Marta, con la barra de madera y las medialunas",
    checks: [...FULL_IDENTITY, "reviews"],
  },
  {
    id: "panaderia-la-espiga",
    shop: "Panadería La Espiga",
    neighborhood: "Villa Crespo",
    purpose: "Para cambiar el horno",
    photo: "/shops/panaderia-la-espiga.jpg",
    photoAlt: "El mostrador de Panadería La Espiga, lleno de pan y facturas",
    checks: ["taxId", "owner"],
  },
  {
    id: "gimnasio-barrio-fuerte",
    shop: "Gimnasio Barrio Fuerte",
    neighborhood: "Chacarita",
    purpose: "Para renovar las máquinas",
    photo: "/shops/gimnasio-barrio-fuerte.jpg",
    photoAlt: "La sala de pesas de Gimnasio Barrio Fuerte",
    checks: [...FULL_IDENTITY, "reviews", "tenure", "fulfilled"],
  },
  {
    id: "libreria-el-gato-negro",
    shop: "Librería El Gato Negro",
    neighborhood: "Almagro",
    purpose: "Para ampliar el local",
    photo: "/shops/libreria-el-gato-negro.jpg",
    photoAlt: "Las estanterías de Librería El Gato Negro, del piso al techo",
    checks: ["taxId", "owner", "premises", "reviews"],
  },
  {
    id: "pizzeria-la-nonna",
    shop: "Pizzería La Nonna",
    neighborhood: "Boedo",
    purpose: "Para sumar un horno a leña",
    photo: "/shops/pizzeria-la-nonna.jpg",
    photoAlt: "El pizzero de Pizzería La Nonna saca una pizza del horno a leña, junto al mostrador de mármol",
    checks: ["taxId"],
  },
  {
    id: "heladeria-don-tito",
    shop: "Heladería Don Tito",
    neighborhood: "Caballito",
    purpose: "Para una cámara de frío más grande",
    photo: "/shops/heladeria-don-tito.jpg",
    photoAlt: "El mostrador de Heladería Don Tito, donde sirven un cucurucho a un abuelo y su nieta",
    checks: ["taxId", "owner", "premises", "reviews"],
  },
];

/** The shop of whoever is using "Mi comercio", until it comes from the wallet. */
export const MY_SHOP = "libreria-el-gato-negro";

export function findCampaign(id: string): Campaign | undefined {
  return CAMPAIGNS.find((c) => c.id === id);
}
