"use client";

import { useState } from "react";
import Link from "next/link";

import { TransactionStatus, useChainCampaigns, useTransaction } from "@/components/chain-hooks";
import { useWallet } from "@/components/wallet-context";
import { Header, Page } from "@/components/header";
import {
  endOfDay, vestedBy, formatAda, formatCredits, formatDay, sumReceipts, type ChainCampaign,
} from "@/lib/adelanto-live";
import { BUTTON_STYLE, CARD_STYLE, CARD_TITLE_STYLE, GRID_STYLE, TITLE_STYLE } from "@/lib/styles";

// A summary reads in two places, cut and never rounded up. The exact amounts
// are where they are spent, in the redemption.
const DECIMALS = 2;

/** What the wallet holds in one campaign. `order` is its place in the list: the cards arrive one after another. */
function Holding({ campaign, order, refresh }: { campaign: ChainCampaign; order: number; refresh: () => void }) {
  const claim = useTransaction(refresh);
  const [progress, setProgress] = useState<string>();
  const { receipts } = campaign;
  const pending = receipts.filter((receipt) => receipt.kind === "receipt");
  const active = receipts.filter((receipt) => receipt.kind === "vesting");
  const ready = active.filter((receipt) => BigInt(receipt.available) > 0n);
  const available = sumReceipts(ready, "available");
  const onActivation = vestedBy(pending.map((receipt) => receipt.credits), campaign.vesting, campaign.now);
  // What the day ends with: the schedule vests more before midnight than a
  // claim would bring right now.
  const byEndOfToday = vestedBy(
    receipts.map((receipt) => receipt.credits), campaign.vesting, endOfDay(campaign.now),
  ) - sumReceipts(receipts, "claimed");
  const ends = campaign.vesting.end;

  async function withdraw() {
    // A claim replaces only the vesting output it spends, so the others keep
    // their reference and the list taken here stays good until the end.
    for (const [i, receipt] of ready.entries()) {
      setProgress(ready.length > 1 ? `Aporte ${i + 1} de ${ready.length}.` : undefined);
      if (!await claim.start(campaign.id, "claim", { vesting: receipt.ref })) break;
    }
    setProgress(undefined);
  }

  async function processReceipts(operation: "activate" | "refund") {
    for (const [i, receipt] of pending.entries()) {
      setProgress(pending.length > 1 ? `Aporte ${i + 1} de ${pending.length}.` : undefined);
      if (!await claim.start(campaign.id, operation, { receipt: receipt.ref })) {
        refresh();
        break;
      }
    }
    setProgress(undefined);
  }

  return (
    <section style={{ animationDelay: `${Math.min(order, 8) * 70}ms` }} className={`${CARD_STYLE} animate-rise`}>
      <Link href={`/campana/${campaign.id}`} transitionTypes={["nav-forward"]}
        className={`${CARD_TITLE_STYLE} self-start transition-colors duration-200 hover:text-primary`}>
        {campaign.shop}
      </Link>
      {campaign.status !== "cancelled" && (BigInt(campaign.balance) > 0n ? (
        // What the wallet already holds, on the ink panel.
        <p className="flex flex-col rounded-field bg-inverse-surface p-space-md text-inverse-on-surface">
          <strong className="font-headline-md text-headline-md tabular-nums">{formatCredits(campaign.balance, DECIMALS)} créditos</strong>
          <span className="font-label-md text-label-md text-white/70">para usar hoy</span>
        </p>
      ) : (
        <p><strong>{formatCredits(campaign.balance, DECIMALS)} créditos</strong> para usar hoy</p>
      ))}
      {receipts.length > 0 && campaign.status !== "cancelled" && (
        <div className="flex flex-col gap-space-xs text-on-surface-variant tabular-nums">
          <p>
            Aportaste {formatAda(sumReceipts(receipts, "principal"), DECIMALS)}
            {receipts.length > 1 && ` en ${receipts.length} aportes`}.
          </p>
          <p>{formatCredits(sumReceipts(receipts, "pending"), DECIMALS)} créditos por retirar.</p>
          {campaign.settledAt === null ? (
            <p>
              Empiezan a habilitarse cuando la campaña se liquide: como muy pronto,
              el {formatDay(campaign.vesting.start)}.
            </p>
          ) : campaign.now < ends && (
            <>
              {byEndOfToday > available + onActivation && (
                <p>Al final de hoy vas a poder retirar {formatCredits(byEndOfToday, DECIMALS)} créditos.</p>
              )}
              <p>Terminan de habilitarse el {formatDay(ends)}.</p>
            </>
          )}
        </div>
      )}
      {pending.length > 0 && campaign.status === "settled" && (
        <div className="flex flex-col gap-space-xs">
          <button type="button" className={BUTTON_STYLE.secondary} disabled={claim.busy || !!progress} aria-busy={claim.busy}
            onClick={() => processReceipts("activate")}>
            Activar {pending.length === 1 ? "cupón" : `${pending.length} cupones`}
          </button>
          {onActivation > 0n ? (
            <p>Ya tenés {formatCredits(onActivation)} créditos habilitados. Los recibís en tu billetera al activar.</p>
          ) : (
            <p>Al activar, tus créditos quedan programados para retirarlos a medida que se habiliten.</p>
          )}
          {pending.length > 1 && (
            <p className="font-body-sm text-body-sm text-on-surface-variant">
              Tu billetera te va a pedir {pending.length} firmas, una por cada aporte.
            </p>
          )}
        </div>
      )}
      {pending.length > 0 && campaign.status === "cancelled" && (
        <div className="flex flex-col gap-space-xs">
          <p>La campaña se canceló. Podés recuperar {formatAda(sumReceipts(pending, "principal"), DECIMALS)} más el depósito de cada recibo.</p>
          <button type="button" className={BUTTON_STYLE.secondary} disabled={claim.busy || !!progress} aria-busy={claim.busy}
            onClick={() => processReceipts("refund")}>
            Solicitar {pending.length === 1 ? "reembolso" : `${pending.length} reembolsos`}
          </button>
        </div>
      )}
      {ready.length > 0 && (
        <>
          <button type="button" className={BUTTON_STYLE.secondary} disabled={claim.busy || !!progress} aria-busy={claim.busy}
            onClick={withdraw}>
            Retirar {formatCredits(available, DECIMALS)} créditos
          </button>
          {ready.length > 1 && (
            <p className="font-body-sm text-body-sm text-on-surface-variant">
              Tu billetera te va a pedir {ready.length} firmas, una por cada aporte.
            </p>
          )}
        </>
      )}
      {BigInt(campaign.balance) > 0n && (
        <Link href={`/canjear/${campaign.id}`} className={BUTTON_STYLE.primary}>Canjear créditos</Link>
      )}
      {progress && <p role="status" className="font-label-md text-label-md text-on-surface">{progress}</p>}
      <TransactionStatus notice={claim.notice} hash={claim.hash} />
    </section>
  );
}

export default function MyCredits() {
  const { state } = useWallet();
  const { data, error, loading, refresh } = useChainCampaigns(undefined, true);
  const holdings = data?.campaigns.filter((campaign) => campaign.receipts.length > 0 || BigInt(campaign.balance) > 0n);
  return (
    <>
      <Header />
      <Page width="wide">
        <h1 className={TITLE_STYLE}>Mis créditos</h1>
        {state.step === "connected" ? (
          <>
            {loading && <p role="status" className="animate-pulse text-on-surface-variant">Consultando tus créditos…</p>}
            {error && <p role="alert">{error}</p>}
            {holdings?.length === 0 && <p className="text-on-surface-variant">Todavía no tenés aportes ni créditos en esta red.</p>}
            {!!holdings?.length && (
              <div className={GRID_STYLE}>
                {holdings.map((campaign, i) => <Holding key={campaign.id} campaign={campaign} order={i} refresh={refresh} />)}
              </div>
            )}
            <button type="button" className={`${BUTTON_STYLE.secondary} lg:self-start`} onClick={refresh}>Actualizar créditos</button>
          </>
        ) : <p className="text-on-surface-variant">Conectá tu billetera para ver tus aportes y créditos.</p>}
      </Page>
    </>
  );
}
