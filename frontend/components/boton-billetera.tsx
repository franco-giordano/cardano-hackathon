"use client";

import { useRef } from "react";

import { ada } from "@/lib/formato";
import { useBilletera } from "./billetera-contexto";

const LACE_URL = "https://www.lace.io";
const FAUCET_URL = "https://docs.cardano.org/cardano-testnets/tools/faucet";

const enlace = "font-semibold text-primary-container underline underline-offset-4";
const botonPrimario =
  "inline-flex min-h-[48px] w-full items-center justify-center gap-space-sm border-2 border-primary-container bg-primary-container px-space-md font-label-lg text-label-lg text-on-primary transition-colors hover:border-primary hover:bg-primary disabled:opacity-60";

function abreviar(direccion: string): string {
  return `${direccion.slice(0, 12)}…${direccion.slice(-6)}`;
}

/**
 * The wallet button of the header and the sheet it opens: which wallets this
 * browser has, the connection, or how to get a wallet when there is none.
 */
export function BotonBilletera() {
  const { estado, reconectando, red, conectar, desconectar } = useBilletera();
  const dialogo = useRef<HTMLDialogElement>(null);
  const conectada = estado.paso === "conectada";

  return (
    <>
      <button
        type="button"
        onClick={() => dialogo.current?.showModal()}
        className={`min-h-[40px] border-2 border-primary-container px-space-md font-label-md text-label-md transition-colors ${
          conectada
            ? "bg-primary-container text-on-primary hover:bg-primary"
            : "bg-surface text-primary-container hover:bg-primary-container hover:text-on-primary"
        }`}
      >
        {conectada
          ? "Billetera conectada"
          : reconectando
            ? "Conectando…"
            : "Conectar billetera"}
      </button>

      <dialog
        ref={dialogo}
        aria-labelledby="billetera-titulo"
        className="m-auto w-[min(100vw-2rem,26rem)] border-2 border-primary-container bg-surface-container-lowest p-space-lg text-on-surface backdrop:bg-primary/40"
      >
        <div className="flex flex-col gap-space-md">
          <h2 id="billetera-titulo" className="font-headline-sm text-headline-sm text-primary">
            Tu billetera
          </h2>

          {red?.billeteraLocal && (
            <p>
              <a href={red.billeteraLocal} target="_blank" rel="noreferrer" className={enlace}>
                Abrir la billetera del devnet
              </a>
              {" "}para crear una cuenta y cargar ADA de prueba.
            </p>
          )}
          {estado.paso === "buscando" && (
            <p className="text-on-surface-variant">
              {reconectando
                ? "Reconectando tu billetera…"
                : "Buscando una billetera en este navegador…"}
            </p>
          )}

          {estado.paso === "sin-conexion" && (
            <p role="alert" className="text-stamp-red">
              No se pudo cargar la conexión con billeteras. Revisá tu internet y
              recargá la página.
            </p>
          )}

          {estado.paso === "sin-billetera" && !red?.billeteraLocal && (
            <>
              <p>
                Para comprar créditos necesitás una billetera. Es una extensión
                del navegador y se instala en un minuto.
              </p>
              <ol className="flex list-decimal flex-col gap-space-sm pl-5">
                <li>
                  <a className={enlace} href={LACE_URL} target="_blank" rel="noreferrer">
                    Instalá Lace
                  </a>{" "}
                  y elegí la red configurada{red ? ` (${red.nombre})` : ""}.
                </li>
                <li>
                  <a className={enlace} href={FAUCET_URL} target="_blank" rel="noreferrer">
                    Pedí plata de prueba
                  </a>{" "}
                  para tu billetera.
                </li>
                <li>Volvé a esta página y recargala.</li>
              </ol>
            </>
          )}

          {(estado.paso === "elegir" || estado.paso === "conectando") && (
            <>
              <p>Conectá tu billetera para comprar créditos y ver los que ya tenés.</p>
              <div className="flex flex-col gap-space-sm">
                {estado.billeteras.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    className={botonPrimario}
                    disabled={estado.paso === "conectando"}
                    onClick={() => conectar(b)}
                  >
                    {/* Wallet icons are data URIs supplied by each extension. */}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={b.icon} alt="" width={22} height={22} />
                    {estado.paso === "conectando" && estado.nombre === b.name
                      ? `Conectando ${b.name}…`
                      : `Conectar ${b.name}`}
                  </button>
                ))}
              </div>
              {estado.paso === "elegir" && estado.error && (
                <p role="alert" className="text-stamp-red">
                  {estado.error}
                </p>
              )}
            </>
          )}

          {estado.paso === "conectada" && (
            <>
              <div className="flex flex-col gap-space-xs">
                <span className="font-label-md text-label-md text-on-surface-variant">
                  Saldo en {estado.conexion.nombre}
                </span>
                <span className="font-headline-lg text-headline-lg text-primary tabular-nums">
                  {ada(estado.conexion.saldo)} {estado.conexion.redDePrueba ? "tADA" : "ADA"}
                </span>
                <span
                  className="font-body-sm text-body-sm text-on-surface-variant"
                  title={estado.conexion.direccion}
                >
                  {abreviar(estado.conexion.direccion)}
                </span>
              </div>
              {red && estado.conexion.redDePrueba !== (red.networkId === 0) && (
                <p role="alert" className="text-stamp-red">
                  Seleccioná {red.nombre} en tu billetera y volvé a conectar.
                </p>
              )}
              <button type="button" className={`${enlace} self-start`} onClick={desconectar}>
                Desconectar
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => dialogo.current?.close()}
            className="min-h-[48px] border-2 border-primary-container bg-surface font-label-lg text-label-lg text-primary-container transition-colors hover:bg-primary-container hover:text-on-primary"
          >
            Cerrar
          </button>
        </div>
      </dialog>
    </>
  );
}
