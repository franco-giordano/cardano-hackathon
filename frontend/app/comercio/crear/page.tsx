import type { Metadata } from "next";

import { Encabezado, Pagina } from "@/components/encabezado";
import { FormularioCampana } from "@/components/formulario-campana";

export const metadata: Metadata = { title: "Crear campaña" };

export default function CrearCampana() {
  return (
    <>
      <Encabezado />
      <Pagina>
        <section className="flex flex-col gap-space-sm">
          <h1 className="font-display-lg-mobile text-display-lg-mobile text-primary">
            Creá tu campaña
          </h1>
          <p className="text-on-surface-variant">
            Tus clientes te adelantan la plata y vos les das un extra en consumo.
          </p>
        </section>
        <FormularioCampana verificaciones={[]} />
      </Pagina>
    </>
  );
}
