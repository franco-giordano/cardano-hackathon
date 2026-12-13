"use client";

import Link from "next/link";

import {
  creditsByDay, describePace, ESTIMATED_DATES_NOTE, formatAda, formatCredits, sumReceipts,
  type ChainCampaign,
} from "@/lib/adelanto-live";
import { BUTTON_STYLE } from "@/lib/styles";
import { useWallet } from "./wallet-context";
import { CreditsChart } from "./credits-chart";

// The amounts here are a summary: two places, cut and never rounded up, so
// the sheet does not show more than the wallet has.
const DECIMALS = 2;

function Stat({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col justify-end">
      <dt className="font-body-sm text-body-sm text-on-surface-variant">{name}</dt>
      <dd className="font-headline-sm text-headline-sm text-primary">{children}</dd>
    </div>
  );
}

function Contributions({ campaign }: { campaign: ChainCampaign }) {
  const { receipts } = campaign;
  if (receipts.length === 0) {
    // A vesting output leaves the chain with its last claim, so having none
    // does not mean the wallet never contributed.
    return (
      <>
        <p>Esta billetera no tiene aportes con créditos por retirar en esta campaña.</p>
        {BigInt(campaign.balance) > 0n && (
          <p>
            Tenés {formatCredits(campaign.balance, DECIMALS)} créditos de este comercio.{" "}
            <Link href="/mis-creditos" className="underline">Ver mis créditos</Link>
          </p>
        )}
      </>
    );
  }
  const available = sumReceipts(receipts, "available");
  const pendingActivation = campaign.status === "settled" && receipts.some(({ kind }) => kind === "receipt");
  // The wallet sees one schedule, by day, whichever contribution the credits
  // come from: every vesting output of a campaign has the same start and end.
  const total = sumReceipts(receipts, "credits");
  const days = creditsByDay(receipts.map((receipt) => receipt.credits), campaign.vesting);
  return (
    <>
      <dl className="grid grid-cols-3 gap-space-sm">
        <Stat name="Aportaste">{formatAda(sumReceipts(receipts, "principal"), DECIMALS)}</Stat>
        <Stat name="Créditos totales">{formatCredits(total, DECIMALS)}</Stat>
        <Stat name="Ya retiraste">{formatCredits(sumReceipts(receipts, "claimed"), DECIMALS)}</Stat>
      </dl>
      {/* Missing only for a contribution worth nothing, or a schedule of years. */}
      {days.length > 0 && total > 0n && <CreditsChart days={days} now={campaign.now} />}
      {/* The chart has every day. In words, only the pace: a row per day
          would be as long as the schedule. */}
      <p className="tabular-nums">{describePace(total, campaign.vesting, DECIMALS)}</p>
      {campaign.settledAt === null && <p className="font-body-sm text-body-sm">{ESTIMATED_DATES_NOTE}</p>}
      {pendingActivation && (
        <Link href="/mis-creditos" className={`${BUTTON_STYLE.secondary} text-center @md:self-start`}>
          Activar cupones en Mis créditos
        </Link>
      )}
      {available > 0n && (
        <Link href="/mis-creditos" className={`${BUTTON_STYLE.secondary} text-center @md:self-start`}>
          Retirar {formatCredits(available, DECIMALS)} créditos en Mis créditos
        </Link>
      )}
    </>
  );
}

/**
 * What the connected wallet put into a campaign and how its credits vest
 * day by day. `campaign` is the answer asked with the wallet: undefined while
 * it loads, and `error` when it failed. Its contents lay themselves out by
 * the width the sheet gets, not the screen's; `className` places the sheet.
 */
export function YourContribution({ campaign, error, className = "" }: {
  campaign?: ChainCampaign;
  error?: string;
  className?: string;
}) {
  const { state, reconnecting } = useWallet();
  return (
    <section className={`@container flex flex-col gap-space-sm border border-primary-container bg-surface-container-lowest p-space-md ${className}`}>
      <h2 className="font-headline-sm text-headline-sm text-primary">Tu aporte</h2>
      {state.step !== "connected" ? (
        reconnecting
          ? <p role="status">Buscando tu billetera…</p>
          : <p>Conectá tu billetera para ver cuánto aportaste y cuántos créditos vas a tener cada día.</p>
      ) : error ? <p role="alert">{error}</p>
        : campaign ? <Contributions campaign={campaign} />
        : <p role="status">Buscando tus aportes…</p>}
    </section>
  );
}
