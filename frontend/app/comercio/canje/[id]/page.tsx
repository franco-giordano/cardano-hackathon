"use client";

import { useParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";

import { EstadoTransaccion, useTransaccion } from "@/components/adelanto-en-red";
import { Encabezado, Pagina } from "@/components/encabezado";
import { adelantoApi, type FirmaAdelanto, mostrarCreditos } from "@/lib/adelanto-live";
import { ESTILO_BOTON } from "@/lib/estilos";

function ConfirmarDesdeRuta() {
  const { id } = useParams<{ id: string }>();
  const [firma, setFirma] = useState<FirmaAdelanto>();
  const [error, setError] = useState<string>();
  const canje = useTransaccion();

  useEffect(() => {
    const controller = new AbortController();
    adelantoApi<FirmaAdelanto>(`?draft=${encodeURIComponent(id)}`, undefined, controller.signal)
      .then(setFirma)
      .catch((cause: Error) => {
        if (!controller.signal.aborted) setError(cause.message);
      });
    return () => controller.abort();
  }, [id]);

  return (
    <>
        <h1 className="font-display-lg-mobile text-display-lg-mobile text-primary">Confirmar canje</h1>
        {error && <p role="alert">{error}</p>}
        {!firma && !error && <p role="status">Buscando el canje…</p>}
        {firma && (
          <section className="flex flex-col gap-space-sm">
            <p>{firma.comercio} · {mostrarCreditos(firma.monto ?? "0")} créditos</p>
            <button type="button" className={ESTILO_BOTON.primario} disabled={canje.ocupado || !!canje.hash}
              onClick={() => canje.aceptar(firma)}>
              Firmar y confirmar el canje
            </button>
            <EstadoTransaccion aviso={canje.aviso} hash={canje.hash} />
          </section>
        )}
    </>
  );
}

export default function ConfirmarCanje() {
  return (
    <>
      <Encabezado />
      <Pagina>
        <Suspense fallback={<p role="status">Buscando el canje…</p>}>
          <ConfirmarDesdeRuta />
        </Suspense>
      </Pagina>
    </>
  );
}
