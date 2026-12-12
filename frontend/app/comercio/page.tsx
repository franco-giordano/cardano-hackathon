"use client";

import Link from "next/link";

import { useCampanasEnRed } from "@/components/adelanto-en-red";
import { useBilletera } from "@/components/billetera-contexto";
import { Encabezado, Pagina } from "@/components/encabezado";
import { mostrarAda } from "@/lib/adelanto-live";
import { ESTILO_BOTON, ESTILO_GRILLA, ESTILO_TITULO } from "@/lib/estilos";

export default function PanelDelComercio() {
  const { estado } = useBilletera();
  const { datos, error, cargando } = useCampanasEnRed(undefined, true);
  const campanas = datos?.campanas.filter((campana) => campana.esComercio);
  return (
    <>
      <Encabezado />
      <Pagina ancho="ancha">
        <h1 className={ESTILO_TITULO}>Tu comercio</h1>
        {estado.paso !== "conectada" ? <p>Conectá la billetera del comercio para ver sus campañas.</p> :
          cargando ? <p role="status">Buscando tus campañas…</p> :
          error ? <p role="alert">{error}</p> :
          !campanas?.length ? <p>Esta billetera todavía no publicó campañas en esta red.</p> : (
            <div className={ESTILO_GRILLA}>
              {campanas.map((campana) => (
                <section key={campana.id} className="flex flex-col gap-space-sm border border-primary-container bg-surface-container-lowest p-space-md">
                  <Link href={`/campana/${campana.id}`} className="font-headline-sm text-headline-sm underline">
                    {campana.comercio}
                  </Link>
                  <p>Recaudaste {mostrarAda(campana.recaudado)}.</p>
                  {campana.estado === "settled" && <p>La campaña se liquidó y ya puede entregar créditos.</p>}
                  {campana.estado === "cancelled" && <p>Campaña cancelada con reembolso.</p>}
                </section>
              ))}
            </div>
          )}
        <Link href="/comercio/crear" className={`${ESTILO_BOTON.primario} lg:self-start`}>Crear una campaña</Link>
        <p>Para confirmar un canje, abrí el enlace o escaneá el código que te comparte el cliente.</p>
      </Pagina>
    </>
  );
}
