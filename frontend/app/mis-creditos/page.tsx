"use client";

import { useState } from "react";
import Link from "next/link";

import { TransactionStatus, useChainCampaigns, useTransaction } from "@/components/chain-hooks";
import { useWallet } from "@/components/wallet-context";
import { Header, Page } from "@/components/header";
import {
  endOfDay, vestedBy, formatAda, formatCredits, formatDay, sumReceipts, type ChainCampaign,
} from "@/lib/adelanto-live";
import { BUTTON_STYLE, GRID_STYLE, TITLE_STYLE } from "@/lib/styles";

// A summary reads in two places, cut and never rounded up. The exact amounts
// are where they are spent, in the redemption.
const DECIMALS = 2;

/**
 * What a wallet holds in one campaign, in a few lines however many times it
 * contributed: the contributions add up. The settlement locks each one in a
 * vesting output of its own and a claim spends one of them, so claiming what
 * several have vested asks for one signature each, one after the other.
 */
function Holding({ campaign, refresh }: { campaign: ChainCampaign; refresh: () => void }) {
  const claim = useTransaction(refresh);
  const [progress, setProgress] = useState<string>();
  const { receipts } = campaign;
  const ready = receipts.filter((receipt) => BigInt(receipt.available) > 0n);
  const available = sumReceipts(receipts, "available");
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

  return (
    <section className="flex flex-col gap-space-sm border border-primary-container bg-surface-container-lowest p-space-md">
      <Link href={`/campana/${campaign.id}`} className="font-headline-sm text-headline-sm text-primary">
        {campaign.shop}
      </Link>
      <p><strong>{formatCredits(campaign.balance, DECIMALS)} créditos</strong> para usar hoy</p>
      {receipts.length > 0 && (
        <div className="flex flex-col gap-space-xs border-t border-outline-variant pt-space-sm">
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
              {byEndOfToday > available && (
                <p>Al final de hoy vas a poder retirar {formatCredits(byEndOfToday, DECIMALS)} créditos.</p>
              )}
              <p>Terminan de habilitarse el {formatDay(ends)}.</p>
            </>
          )}
        </div>
      )}
      {ready.length > 0 && (
        <>
          <button type="button" className={BUTTON_STYLE.secondary} disabled={claim.busy || !!progress}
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
      {progress && <p role="status" className="font-body-sm text-body-sm text-primary">{progress}</p>}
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
            {loading && <p role="status">Consultando tus créditos…</p>}
            {error && <p role="alert">{error}</p>}
            {holdings?.length === 0 && <p>Todavía no tenés aportes ni créditos en esta red.</p>}
            {!!holdings?.length && (
              <div className={GRID_STYLE}>
                {holdings.map((campaign) => <Holding key={campaign.id} campaign={campaign} refresh={refresh} />)}
              </div>
            )}
            <button type="button" className={`${BUTTON_STYLE.secondary} lg:self-start`} onClick={refresh}>Actualizar créditos</button>
          </>
        ) : <p>Conectá tu billetera para ver tus aportes y créditos.</p>}
      </Page>
    </>
  );
}
