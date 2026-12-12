"use client";

import { useState } from "react";
import Link from "next/link";

import { useCampanasEnRed } from "@/components/adelanto-en-red";
import { useBilletera } from "@/components/billetera-contexto";
import { Encabezado, Pagina } from "@/components/encabezado";
import { Pestanas } from "@/components/pestanas";
import { listaParaLiquidar, mostrarAda, mostrarFecha, separarCampanas } from "@/lib/adelanto-live";
import { ESTILO_BOTON, ESTILO_GRILLA, ESTILO_TITULO } from "@/lib/estilos";

const LISTAS = {
  abiertas: { nombre: "Abiertas", vacia: "No tenés campañas abiertas en esta red." },
  cerradas: { nombre: "Cerradas", vacia: "Todavía no cerraste ninguna campaña en esta red." },
} as const;

export default function PanelDelComercio() {
  const { estado } = useBilletera();
  const { datos, error, cargando } = useCampanasEnRed(undefined, true);
  const [lista, setLista] = useState<keyof typeof LISTAS>("abiertas");
  const listas = separarCampanas(datos?.campanas.filter((campana) => campana.esComercio) ?? []);
  return (
    <>
      <Encabezado />
      <Pagina ancho="ancha">
        <h1 className={ESTILO_TITULO}>Tu comercio</h1>
        {estado.paso !== "conectada" ? <p>Conectá la billetera del comercio para ver sus campañas.</p> :
          cargando ? <p role="status">Buscando tus campañas…</p> :
          error ? <p role="alert">{error}</p> :
          listas.abiertas.length + listas.cerradas.length === 0 ? <p>Esta billetera todavía no publicó campañas en esta red.</p> : (
            <>
              <Pestanas
                etiqueta="Tus campañas"
                actual={lista}
                elegir={setLista}
                opciones={(["abiertas", "cerradas"] as const).map((clave) => ({
                  clave, nombre: LISTAS[clave].nombre, cantidad: listas[clave].length,
                }))}
              />
              {listas[lista].length === 0 && <p>{LISTAS[lista].vacia}</p>}
              <div className={ESTILO_GRILLA}>
                {listas[lista].map((campana) => (
                  <section key={campana.id} className="flex flex-col gap-space-sm border border-primary-container bg-surface-container-lowest p-space-md">
                    <Link href={`/campana/${campana.id}`} className="font-headline-sm text-headline-sm underline">
                      {campana.comercio}
                    </Link>
                    {campana.estado === "cancelled" ? (
                      <p>
                        Se canceló con {mostrarAda(campana.recaudado)} de {mostrarAda(campana.meta)} recaudados
                        y los aportes se reembolsaron.
                      </p>
                    ) : <p>Recaudaste {mostrarAda(campana.recaudado)} de {mostrarAda(campana.meta)}.</p>}
                    {listaParaLiquidar(campana) && <p>El plazo venció: ya se puede liquidar desde la página de la campaña.</p>}
                    {campana.liquidada !== null && (
                      <p>Se liquidó el {mostrarFecha(campana.liquidada)}. Desde entonces tus clientes retiran sus créditos a medida que se habilitan.</p>
                    )}
                  </section>
                ))}
              </div>
            </>
          )}
        <Link href="/comercio/crear" className={`${ESTILO_BOTON.primario} lg:self-start`}>Crear una campaña</Link>
        <p>Para confirmar un canje, abrí el enlace o escaneá el código que te comparte el cliente.</p>
      </Pagina>
    </>
  );
}
