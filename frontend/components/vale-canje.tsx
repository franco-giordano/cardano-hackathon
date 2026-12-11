"use client";

import { useMemo, useState } from "react";
import QRCode from "qrcode";

import { leerUnidades, mostrarCreditos } from "@/lib/adelanto-live";
import { ESTILO_BOTON } from "@/lib/estilos";
import { EstadoTransaccion, useTransaccion } from "./adelanto-en-red";

function trazoQr(texto: string) {
  const { modules } = QRCode.create(texto, { errorCorrectionLevel: "M" });
  let trazo = "";
  for (let fila = 0; fila < modules.size; fila++) {
    for (let columna = 0; columna < modules.size; columna++) {
      if (modules.get(fila, columna)) trazo += `M${columna} ${fila}h1v1h-1z`;
    }
  }
  return { lado: modules.size, trazo };
}

export function ValeCanje({ campanaId, creditos }: { campanaId: string; creditos: bigint }) {
  const [monto, setMonto] = useState(() => mostrarCreditos(creditos < 1_000_000n ? creditos : 1_000_000n));
  const canje = useTransaccion();
  const amount = leerUnidades(monto);
  const valido = amount > 0n && amount <= creditos;
  const enlace = canje.canje ? `${window.location.origin}/comercio/canje/${canje.canje}` : null;
  const qr = useMemo(() => enlace ? trazoQr(enlace) : null, [enlace]);

  return (
    <section className="torn-edge-bottom mb-2 flex flex-col gap-space-md border-x border-t border-primary-container bg-secondary-container p-space-lg text-on-secondary-fixed">
      <p>Tenés {mostrarCreditos(creditos)} créditos disponibles.</p>
      <label htmlFor="monto-canje" className="font-label-lg text-label-lg">Créditos a canjear</label>
      <input
        id="monto-canje" inputMode="decimal" autoComplete="off" value={monto}
        onChange={(event) => setMonto(event.target.value)}
        className="min-h-[48px] border border-primary-container bg-surface px-space-md font-headline-md text-primary"
      />
      <button type="button" className={ESTILO_BOTON.primario} disabled={!valido || canje.ocupado}
        onClick={() => canje.iniciar(campanaId, "redeem", { amount: amount.toString() })}>
        Firmar canje
      </button>
      {qr && enlace && (
        <>
          <a href={enlace} className="break-all underline">Enlace para confirmar el canje</a>
          <svg role="img" aria-label="Código de confirmación para el comercio" viewBox={`0 0 ${qr.lado} ${qr.lado}`}
            className="mx-auto w-48 border-8 border-white bg-white text-primary-container">
            <path d={qr.trazo} fill="currentColor" />
          </svg>
        </>
      )}
      <EstadoTransaccion aviso={canje.aviso} hash={canje.hash} />
    </section>
  );
}
