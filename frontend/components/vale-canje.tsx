"use client";

import { useMemo, useState } from "react";
import QRCode from "qrcode";

import { leerMonto, miles, pesos } from "@/lib/formato";

const MONTOS_RAPIDOS = [1_000n, 2_500n, 5_000n];

/** The code as one SVG path, a square per dark module. */
function trazoQr(texto: string): { lado: number; trazo: string } {
  const { modules } = QRCode.create(texto, { errorCorrectionLevel: "M" });
  let trazo = "";
  for (let fila = 0; fila < modules.size; fila++) {
    for (let columna = 0; columna < modules.size; columna++) {
      if (modules.get(fila, columna)) trazo += `M${columna} ${fila}h1v1h-1z`;
    }
  }
  return { lado: modules.size, trazo };
}

/**
 * The redeem voucher: how much to spend and the code the shop scans. The code
 * carries the campaign and the amount; the shop's side builds the redeem
 * transaction from it, which both then sign.
 */
export function ValeCanje({
  campanaId,
  creditos,
}: {
  campanaId: string;
  /** What the buyer can spend today. */
  creditos: bigint;
}) {
  const [monto, setMonto] = useState(creditos < 2_500n ? creditos : 2_500n);
  const excedido = monto > creditos;
  const valido = monto > 0n && !excedido;
  const qr = useMemo(
    () => trazoQr(`adelanto:canje?campana=${campanaId}&monto=${monto}`),
    [campanaId, monto],
  );

  return (
    <>
      <section
        aria-label="Canjear créditos"
        className="torn-edge-bottom mb-2 flex flex-col gap-space-md border-x border-t border-on-secondary-fixed bg-secondary-container p-space-lg"
      >
        <div className="flex flex-col gap-space-sm">
          <label
            htmlFor="monto-canje"
            className="font-label-lg text-label-lg text-on-secondary-fixed"
          >
            Vas a gastar
          </label>
          <div className="relative flex items-center">
            <span className="pointer-events-none absolute left-space-md font-headline-md text-headline-md text-on-secondary-fixed">
              $
            </span>
            <input
              id="monto-canje"
              inputMode="numeric"
              autoComplete="off"
              aria-invalid={excedido}
              aria-describedby={excedido ? "monto-canje-error" : undefined}
              value={miles(monto)}
              onChange={(e) => setMonto(leerMonto(e.target.value))}
              className="min-h-[48px] w-full border border-primary-container bg-surface pr-space-md pl-8 font-headline-md text-headline-md text-primary tabular-nums"
            />
          </div>
          <div className="grid grid-cols-3 gap-space-sm pt-space-xs">
            {MONTOS_RAPIDOS.map((rapido) => (
              <button
                key={rapido.toString()}
                type="button"
                aria-pressed={monto === rapido}
                disabled={rapido > creditos}
                onClick={() => setMonto(rapido)}
                className={`min-h-[48px] border-2 border-primary-container font-label-md text-label-md tabular-nums transition-colors disabled:opacity-40 ${
                  monto === rapido
                    ? "bg-primary-container text-on-primary"
                    : "bg-surface text-primary-container hover:bg-primary-container hover:text-on-primary"
                }`}
              >
                {pesos(rapido)}
              </button>
            ))}
          </div>
        </div>

        {valido ? (
          <>
            <div className="mx-auto w-full max-w-[16rem] border border-primary-container bg-surface-container-lowest p-space-md">
              <svg
                role="img"
                aria-label={`Código para canjear ${pesos(monto)}`}
                viewBox={`0 0 ${qr.lado} ${qr.lado}`}
                shapeRendering="crispEdges"
                className="block h-auto w-full text-primary-container"
              >
                <path d={qr.trazo} fill="currentColor" />
              </svg>
            </div>
            <p className="text-center font-body-sm text-body-sm text-on-secondary-fixed">
              Mostrale este código al comercio para que confirme el canje.
            </p>
          </>
        ) : (
          <p
            id="monto-canje-error"
            role="alert"
            className="font-body-sm text-body-sm font-semibold text-on-secondary-fixed"
          >
            {excedido
              ? `Tenés ${pesos(creditos)} para usar hoy. Escribí un monto menor o igual.`
              : "Escribí cuánto vas a gastar para ver el código."}
          </p>
        )}
      </section>

      <section className="border border-primary-container bg-surface-container-lowest p-space-md">
        <ol className="flex flex-col divide-y divide-outline-variant">
          <li className="pb-space-sm">1. El comercio escanea el código</li>
          <li className="py-space-sm">2. Vos confirmás en tu billetera</li>
          <li className="pt-space-sm">
            3. Se descuentan{" "}
            <strong className="font-semibold text-primary-container tabular-nums">
              {pesos(valido ? monto : 0n)}
            </strong>{" "}
            de tus créditos
          </li>
        </ol>
      </section>

      {valido && (
        <p className="font-label-lg text-label-lg text-primary tabular-nums">
          Te van a quedar {pesos(creditos - monto)} para usar hoy.
        </p>
      )}
    </>
  );
}
