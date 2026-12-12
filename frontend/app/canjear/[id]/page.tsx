"use client";

import { Suspense } from "react";
import { useParams } from "next/navigation";

import { useCampanasEnRed } from "@/components/adelanto-en-red";
import { useBilletera } from "@/components/billetera-contexto";
import { Encabezado, Pagina } from "@/components/encabezado";
import { ValeCanje } from "@/components/vale-canje";
import { ESTILO_TITULO } from "@/lib/estilos";

function CanjearDesdeRuta() {
  const { id } = useParams<{ id: string }>();
  const { estado } = useBilletera();
  const { datos, cargando, error } = useCampanasEnRed(id, true);
  const campana = datos?.campanas[0];
  return (
    <>
        <h1 className={ESTILO_TITULO}>
          {campana ? `Canjear en ${campana.comercio}` : "Canjear créditos"}
        </h1>
        {estado.paso !== "conectada" ? <p>Conectá la billetera que tiene los créditos.</p> :
          cargando ? <p role="status">Consultando tus créditos…</p> :
          error ? <p role="alert">{error}</p> :
          campana && BigInt(campana.saldo) > 0n
            ? <ValeCanje key={campana.id} campanaId={campana.id} creditos={BigInt(campana.saldo)} />
            : <p>Todavía no tenés créditos disponibles para canjear en este comercio.</p>}
    </>
  );
}

export default function Canjear() {
  return (
    <>
      <Encabezado />
      <Pagina>
        <Suspense fallback={<p role="status">Cargando tus créditos…</p>}>
          <CanjearDesdeRuta />
        </Suspense>
      </Pagina>
    </>
  );
}
