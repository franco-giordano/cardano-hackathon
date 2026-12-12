"use client";

import { useRef } from "react";

import { formatBalance } from "@/lib/format";
import { useWallet } from "./wallet-context";

const LACE_URL = "https://www.lace.io";
const FAUCET_URL = "https://docs.cardano.org/cardano-testnets/tools/faucet";

const link = "font-semibold text-primary-container underline underline-offset-4";
const primaryButton =
  "inline-flex min-h-[48px] w-full items-center justify-center gap-space-sm border-2 border-primary-container bg-primary-container px-space-md font-label-lg text-label-lg text-on-primary transition-colors hover:border-primary hover:bg-primary disabled:opacity-60";

function shorten(address: string): string {
  return `${address.slice(0, 12)}…${address.slice(-6)}`;
}

/**
 * The wallet button of the header and the sheet it opens: which wallets this
 * browser has, the connection, or how to get a wallet when there is none.
 */
export function WalletButton() {
  const { state, reconnecting, network, connect, disconnect } = useWallet();
  const dialog = useRef<HTMLDialogElement>(null);
  const connected = state.step === "connected";

  return (
    <>
      <button
        type="button"
        onClick={() => dialog.current?.showModal()}
        className={`min-h-[40px] border-2 border-primary-container px-space-md font-label-md text-label-md transition-colors ${
          connected
            ? "bg-primary-container text-on-primary hover:bg-primary"
            : "bg-surface text-primary-container hover:bg-primary-container hover:text-on-primary"
        }`}
      >
        {connected
          ? "Billetera conectada"
          : reconnecting
            ? "Conectando…"
            : "Conectar billetera"}
      </button>

      <dialog
        ref={dialog}
        aria-labelledby="wallet-title"
        className="m-auto w-[min(100vw-2rem,26rem)] border-2 border-primary-container bg-surface-container-lowest p-space-lg text-on-surface backdrop:bg-primary/40"
      >
        <div className="flex flex-col gap-space-md">
          <h2 id="wallet-title" className="font-headline-sm text-headline-sm text-primary">
            Tu billetera
          </h2>

          {network?.localWallet && (
            <p>
              <a href={network.localWallet} target="_blank" rel="noreferrer" className={link}>
                Abrir la billetera del devnet
              </a>
              {" "}para crear una cuenta y cargar ADA de prueba.
            </p>
          )}
          {state.step === "searching" && (
            <p className="text-on-surface-variant">
              {reconnecting
                ? "Reconectando tu billetera…"
                : "Buscando una billetera en este navegador…"}
            </p>
          )}

          {state.step === "offline" && (
            <p role="alert" className="text-stamp-red">
              No se pudo cargar la conexión con billeteras. Revisá tu internet y
              recargá la página.
            </p>
          )}

          {state.step === "no-wallet" && !network?.localWallet && (
            <>
              <p>
                Para comprar créditos necesitás una billetera. Es una extensión
                del navegador y se instala en un minuto.
              </p>
              <ol className="flex list-decimal flex-col gap-space-sm pl-5">
                <li>
                  <a className={link} href={LACE_URL} target="_blank" rel="noreferrer">
                    Instalá Lace
                  </a>{" "}
                  y elegí la red configurada{network ? ` (${network.name})` : ""}.
                </li>
                <li>
                  <a className={link} href={FAUCET_URL} target="_blank" rel="noreferrer">
                    Pedí plata de prueba
                  </a>{" "}
                  para tu billetera.
                </li>
                <li>Volvé a esta página y recargala.</li>
              </ol>
            </>
          )}

          {(state.step === "choose" || state.step === "connecting") && (
            <>
              <p>Conectá tu billetera para comprar créditos y ver los que ya tenés.</p>
              <div className="flex flex-col gap-space-sm">
                {state.wallets.map((w) => (
                  <button
                    key={w.id}
                    type="button"
                    className={primaryButton}
                    disabled={state.step === "connecting"}
                    onClick={() => connect(w)}
                  >
                    {/* Wallet icons are data URIs supplied by each extension. */}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={w.icon} alt="" width={22} height={22} />
                    {state.step === "connecting" && state.name === w.name
                      ? `Conectando ${w.name}…`
                      : `Conectar ${w.name}`}
                  </button>
                ))}
              </div>
              {state.step === "choose" && state.error && (
                <p role="alert" className="text-stamp-red">
                  {state.error}
                </p>
              )}
            </>
          )}

          {state.step === "connected" && (
            <>
              <div className="flex flex-col gap-space-xs">
                <span className="font-label-md text-label-md text-on-surface-variant">
                  Saldo en {state.connection.name}
                </span>
                <span className="font-headline-lg text-headline-lg text-primary tabular-nums">
                  {formatBalance(state.connection.balance)} {state.connection.isTestnet ? "tADA" : "ADA"}
                </span>
                <span
                  className="font-body-sm text-body-sm text-on-surface-variant"
                  title={state.connection.address}
                >
                  {shorten(state.connection.address)}
                </span>
              </div>
              {network && state.connection.isTestnet !== (network.networkId === 0) && (
                <p role="alert" className="text-stamp-red">
                  Seleccioná {network.name} en tu billetera y volvé a conectar.
                </p>
              )}
              <button type="button" className={`${link} self-start`} onClick={disconnect}>
                Desconectar
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => dialog.current?.close()}
            className="min-h-[48px] border-2 border-primary-container bg-surface font-label-lg text-label-lg text-primary-container transition-colors hover:bg-primary-container hover:text-on-primary"
          >
            Cerrar
          </button>
        </div>
      </dialog>
    </>
  );
}
