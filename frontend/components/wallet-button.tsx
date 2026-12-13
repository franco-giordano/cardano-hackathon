"use client";

import { useRef } from "react";

import { formatBalance } from "@/lib/format";
import { BUTTON_STYLE, LINK_STYLE } from "@/lib/styles";
import { Icon } from "./icon";
import { useWallet } from "./wallet-context";

const LACE_URL = "https://www.lace.io";
const FAUCET_URL = "https://docs.cardano.org/cardano-testnets/tools/faucet";

function shorten(address: string): string {
  return `${address.slice(0, 12)}…${address.slice(-6)}`;
}

/**
 * The wallet button of the header and the sheet it opens: which wallets this
 * browser has, the connection, or how to get a wallet when there is none. The
 * sheet comes up from the bottom of a phone and sits in the middle of a wide
 * screen; a click on the dimmed page behind it closes it.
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
        aria-busy={reconnecting && !connected}
        className={`inline-flex min-h-[40px] items-center gap-space-sm rounded-full px-space-md font-label-md text-label-md transition-[background-color,color,transform] duration-200 ease-out-quart active:scale-[0.97] ${
          connected
            ? "bg-surface-container text-on-surface hover:bg-surface-container-high"
            : "bg-on-surface text-inverse-on-surface hover:bg-primary"
        }`}
      >
        {connected
          ? <span aria-hidden className="size-2 rounded-full bg-success" />
          : <Icon name="wallet" className="size-5" />}
        {connected
          ? "Billetera conectada"
          : reconnecting
            ? "Conectando…"
            : "Conectar billetera"}
      </button>

      <dialog
        ref={dialog}
        aria-labelledby="wallet-title"
        onClick={(event) => {
          if (event.target === event.currentTarget) event.currentTarget.close();
        }}
        className="sheet mx-auto mt-auto mb-0 w-full max-w-full rounded-t-[1.75rem] bg-surface-container-lowest text-on-surface shadow-float sm:m-auto sm:w-[26rem] sm:rounded-card"
      >
        <div className="flex flex-col gap-space-md p-space-lg pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
          {/* The handle of a sheet that came up from the bottom edge. */}
          <span aria-hidden className="-mt-space-sm h-1 w-10 self-center rounded-full bg-outline-variant sm:hidden" />
          <h2 id="wallet-title" className="font-headline-md text-headline-md text-on-surface">
            Tu billetera
          </h2>

          {network?.localWallet && (
            <p>
              <a href={network.localWallet} target="_blank" rel="noreferrer" className={LINK_STYLE}>
                Abrir la billetera del devnet
              </a>
              {" "}para crear una cuenta y cargar ADA de prueba.
            </p>
          )}
          {state.step === "searching" && (
            <p className="animate-pulse text-on-surface-variant">
              {reconnecting
                ? "Reconectando tu billetera…"
                : "Buscando una billetera en este navegador…"}
            </p>
          )}

          {state.step === "offline" && (
            <p role="alert" className="text-error">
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
                  <a className={LINK_STYLE} href={LACE_URL} target="_blank" rel="noreferrer">
                    Instalá Lace
                  </a>{" "}
                  y elegí la red configurada{network ? ` (${network.name})` : ""}.
                </li>
                <li>
                  <a className={LINK_STYLE} href={FAUCET_URL} target="_blank" rel="noreferrer">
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
                    className={`${BUTTON_STYLE.primary} w-full`}
                    disabled={state.step === "connecting"}
                    aria-busy={state.step === "connecting" && state.name === w.name}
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
                <p role="alert" className="text-error">
                  {state.error}
                </p>
              )}
            </>
          )}

          {state.step === "connected" && (
            <>
              <div className="flex flex-col gap-space-xs rounded-field bg-inverse-surface p-space-md text-inverse-on-surface">
                <span className="font-label-md text-label-md text-white/70">
                  Saldo en {state.connection.name}
                </span>
                <span className="font-headline-lg text-headline-lg tabular-nums">
                  {formatBalance(state.connection.balance)} {state.connection.isTestnet ? "tADA" : "ADA"}
                </span>
                <span
                  className="font-body-sm text-body-sm text-white/70"
                  title={state.connection.address}
                >
                  {shorten(state.connection.address)}
                </span>
              </div>
              {network && state.connection.isTestnet !== (network.networkId === 0) && (
                <p role="alert" className="text-error">
                  Seleccioná {network.name} en tu billetera y volvé a conectar.
                </p>
              )}
              <button type="button" className={`${LINK_STYLE} self-start`} onClick={disconnect}>
                Desconectar
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => dialog.current?.close()}
            className={BUTTON_STYLE.secondary}
          >
            Cerrar
          </button>
        </div>
      </dialog>
    </>
  );
}
