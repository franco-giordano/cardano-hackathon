"use client";

import { useEffect, useRef, useState } from "react";

import {
  adelantoApi, type AdelantoCatalog, type AdelantoSubmission, type AdelantoSignRequest, type AdelantoOperation,
} from "@/lib/adelanto-live";
import { useWallet, walletAddresses, type Connection } from "./wallet-context";

export function useChainCampaigns(id?: string, withWallet = false) {
  const { state } = useWallet();
  const connection = withWallet && state.step === "connected" ? state.connection : undefined;
  const params = new URLSearchParams();
  if (id) params.set("id", id);
  const publicUrl = `?${params}`;
  const url = connection ? `${publicUrl}&wallet=${connection.address}` : publicUrl;
  const [revision, setRevision] = useState(0);
  // The last answer to each request. The one asked without a wallet is kept
  // apart from the wallet's, so a screen can show what is public while the
  // wallet's answer loads, or when it fails.
  const [responses, setResponses] = useState<Record<string, { data?: AdelantoCatalog; error?: string }>>({});
  useEffect(() => {
    const controller = new AbortController();
    const request = async () => {
      if (!connection) return adelantoApi<AdelantoCatalog>(publicUrl, undefined, controller.signal);
      const { address, addresses } = await walletAddresses(connection.wallet);
      return adelantoApi<AdelantoCatalog>("", { operation: "catalog", id, address, addresses }, controller.signal);
    };
    request().then((data) => setResponses((previous) => ({ ...previous, [url]: { data } })))
      .catch((error: Error) => {
        if (!controller.signal.aborted) {
          setResponses((previous) => ({ ...previous, [url]: { error: error.message } }));
        }
      });
    return () => controller.abort();
  }, [connection, id, publicUrl, revision, url]);
  const current = responses[url] as (typeof responses)[string] | undefined;
  return {
    ...current,
    loading: !current,
    /** What the same request answered without a wallet, if it was asked. */
    publicData: responses[publicUrl]?.data,
    refresh: () => setRevision((previous) => previous + 1),
  };
}

async function sign(signRequest: AdelantoSignRequest, connection: Connection) {
  if (await connection.wallet.getNetworkId() !== signRequest.network.networkId) {
    throw new Error(`Seleccioná ${signRequest.network.name} en tu billetera y volvé a conectar.`);
  }
  const witness = await connection.wallet.signTx(signRequest.cbor, true, false);
  return adelantoApi<AdelantoSubmission>("", { draft: signRequest.id, witness });
}

/**
 * Asks whether a transaction is in a block until it is, for about 105
 * seconds. A public network takes about 20 seconds per block and a devnet
 * one, so the first question comes after 2 seconds and each wait is half as
 * long again as the last, up to 10: 13 questions at most.
 */
async function waitForConfirmation(hash: string) {
  for (let delay = 2_000, total = 0; total < 100_000; total += delay, delay = Math.min(delay * 1.5, 10_000)) {
    await new Promise((resolve) => setTimeout(resolve, delay));
    const status = await adelantoApi<{ status: string }>(`?tx=${hash}`).catch(() => null);
    if (status?.status === "included") return true;
    if (status?.status === "failed") throw new Error("La transacción entró en un bloque, pero el contrato la rechazó.");
  }
  return false;
}

export function useTransaction(refresh?: () => void) {
  const { state } = useWallet();
  const [notice, setNotice] = useState<string>();
  const [hash, setHash] = useState<string>();
  const [published, setPublished] = useState<string>();
  const [redemption, setRedemption] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [settlementReview, setSettlementReview] = useState<AdelantoSignRequest>();
  const inFlight = useRef(false);

  /** Resolves to true once the transaction is in a block, so a caller can chain the next one. */
  async function run(
    action: ((connection: Connection) => Promise<AdelantoSignRequest>) | string,
    reviewed = false,
  ): Promise<boolean> {
    if (inFlight.current) return false;
    if (state.step !== "connected") {
      setNotice("Conectá tu billetera para continuar.");
      return false;
    }
    inFlight.current = true;
    setBusy(true);
    setHash(undefined);
    setPublished(undefined);
    setRedemption(undefined);
    setSettlementReview(undefined);
    setNotice("Preparando la transacción…");
    try {
      const signRequest = typeof action === "function" ? await action(state.connection) : undefined;
      if (signRequest?.settlementCost && !reviewed) {
        setSettlementReview(signRequest);
        setNotice(undefined);
        return false;
      }
      if (signRequest) setNotice("Confirmá la firma en tu billetera…");
      const submission = signRequest ? await sign(signRequest, state.connection) :
        await adelantoApi<AdelantoSubmission>("", { draft: action });
      if (submission.status === "awaiting-merchant") {
        setRedemption(signRequest?.id);
        setNotice("Firmaste el canje. Compartí el enlace con el comercio para que lo confirme.");
        return false;
      }
      setHash(submission.hash);
      setNotice("Transacción enviada. Esperando confirmación…");
      const included = await waitForConfirmation(submission.hash);
      setNotice(included ? "Confirmada en Cardano." : "Enviada a Cardano. La confirmación sigue pendiente.");
      if (included) {
        setPublished(submission.campaign);
      }
      refresh?.();
      return included;
    } catch (error) {
      const failure = error as { message?: string; info?: string; code?: number };
      setNotice(failure.code === 2 ? "Se canceló la firma en la billetera." :
        failure.info || failure.message || "No se pudo completar la transacción.");
      return false;
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return {
    notice, hash, redemption, published, busy,
    start: (id: string, operation: AdelantoOperation, extra: { amount?: string; vesting?: string; receipt?: string } = {}) =>
      run(async ({ wallet }) => adelantoApi("", { id, operation, ...await walletAddresses(wallet), ...extra })),
    settlementReview,
    dismissSettlementReview: () => setSettlementReview(undefined),
    confirmSettlement: () => {
      if (!settlementReview) return;
      setSettlementReview(undefined);
      return run(async () => settlementReview, true);
    },
    resume: (id: string) => run(id),
    accept: (signRequest: AdelantoSignRequest) => run(async () => signRequest),
  };
}

/**
 * Where a transaction is: the step it is on and, once it is sent, the link to
 * its receipt on the explorer (or its hash, on a network that has none, like
 * the local devnet). It sits under the button that started it, which can be
 * below the fold, so it brings itself into view when it appears and again
 * when the receipt arrives.
 */
export function TransactionStatus({ notice, hash }: { notice?: string; hash?: string }) {
  const { network } = useWallet();
  const explorer = network?.transactionExplorer;
  const box = useRef<HTMLDivElement>(null);
  const shown = !!notice || !!hash;
  useEffect(() => {
    if (!shown) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    box.current?.scrollIntoView({ block: "nearest", behavior: still ? "auto" : "smooth" });
  }, [shown, hash]);
  if (!shown) return null;
  return (
    <div ref={box} role="status" className="flex scroll-my-28 animate-fade-in flex-col items-start gap-space-xs rounded-field bg-surface-container px-space-md py-space-sm font-body-sm text-body-sm break-words text-on-surface">
      {/* Keyed by its text, so each new step of a transaction steps in. */}
      {notice && <span key={notice} className="animate-tick font-label-md text-label-md">{notice}</span>}
      {hash && (explorer ? (
        <a href={explorer + encodeURIComponent(hash)} target="_blank" rel="noopener noreferrer"
          className="font-semibold underline decoration-outline underline-offset-4 transition-colors duration-200 hover:text-primary hover:decoration-primary">
          Ver comprobante
        </a>
      ) : <p className="font-mono text-xs break-all">{hash}</p>)}
    </div>
  );
}
