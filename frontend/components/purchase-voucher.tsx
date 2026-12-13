"use client";

import { useState } from "react";
import { creditsFor } from "cardano-hackathon-off-chain/math";

import {
  adaToLovelace, describePace, scheduleLength, ESTIMATED_DATES_NOTE, parseUnits, formatAda, formatCredits,
  type ChainCampaign,
} from "@/lib/adelanto-live";
import { formatPercent } from "@/lib/format";
import { TransactionStatus, useTransaction } from "./chain-hooks";

const QUICK_AMOUNTS = [5n, 10n, 20n];

/**
 * The purchase voucher, on the yellow duplicate sheet: type what you put in,
 * read what you get and how it reaches you. The numbers come from the
 * arithmetic the contract checks.
 */
export function PurchaseVoucher({ campaign, refresh }: { campaign: ChainCampaign; refresh: () => void }) {
  const [amountText, setAmountText] = useState("10");
  const purchase = useTransaction(refresh);
  const principal = parseUnits(amountText);
  const extra = BigInt(campaign.bonusBps);
  const credits = creditsFor(principal, { num: 10_000n + extra, den: 10_000n });
  const duration = scheduleLength(campaign.vesting);

  function buy() {
    if (principal > 0n) void purchase.start(campaign.id, "contribute", { amount: principal.toString() });
  }

  return (
    <section
      aria-label="Comprar créditos"
      className="torn-edge-bottom mb-2 flex flex-col gap-space-md border-x border-t border-on-secondary-fixed bg-secondary-container p-space-lg"
    >
      <div className="flex flex-col gap-space-sm">
        <label
          htmlFor="amount"
          className="font-label-lg text-label-lg text-on-secondary-fixed"
        >
          Ponés
        </label>
        <div className="relative flex items-center">
          <span className="pointer-events-none absolute left-space-md font-headline-md text-headline-md text-on-secondary-fixed">
            ADA
          </span>
          <input
            id="amount"
            inputMode="decimal"
            autoComplete="off"
            value={amountText}
            disabled={purchase.busy}
            onChange={(e) => setAmountText(e.target.value)}
            className="min-h-[48px] w-full border border-primary-container bg-surface pr-space-md pl-20 font-headline-md text-headline-md text-primary tabular-nums"
          />
        </div>
        <p className="text-body-sm">Usá una coma para los decimales. Vas a aportar {formatAda(principal)}.</p>
        <div className="grid grid-cols-3 gap-space-sm pt-space-xs">
          {QUICK_AMOUNTS.map((quick) => (
            <button
              key={quick.toString()}
              type="button"
              aria-pressed={principal === adaToLovelace(quick)}
              disabled={purchase.busy}
              onClick={() => setAmountText(quick.toString())}
              className={`min-h-[48px] border-2 border-primary-container font-label-md text-label-md tabular-nums transition-colors ${
                principal === adaToLovelace(quick)
                  ? "bg-primary-container text-on-primary"
                  : "bg-surface text-primary-container hover:bg-primary-container hover:text-on-primary"
              }`}
            >
              {formatAda(adaToLovelace(quick))}
            </button>
          ))}
        </div>
      </div>

      <div
        aria-live="polite"
        className="flex flex-col gap-space-xs border-t border-dashed border-on-secondary-fixed pt-space-md"
      >
        <span className="font-label-lg text-label-lg text-on-secondary-fixed">Recibís</span>
        <span className="font-display-lg text-display-lg text-stamp-red tabular-nums">
          {formatCredits(credits)}
        </span>
        <p className="font-body-sm text-body-sm text-on-secondary-fixed">
          en créditos para gastar en el local, un {formatPercent(extra)} % más
          por pagar antes
        </p>
      </div>

      {/* Outside the live region: a screen reader hears the total on every
          keystroke, not how it arrives. The campaign is still open, so the
          schedule counts from its close. */}
      <div className="flex flex-col gap-space-xs text-on-secondary-fixed">
        <span className="font-label-lg text-label-lg">
          {duration ? `Te llegan de a poco, durante ${duration}` : "Te llegan todos el mismo día"}
        </span>
        <p className="font-body-sm text-body-sm tabular-nums">{describePace(credits, campaign.vesting, 2)}</p>
        <p className="font-body-sm text-body-sm">{ESTIMATED_DATES_NOTE}</p>
        <p className="font-body-sm text-body-sm">
          La compra incluye un depósito de al menos {formatAda(campaign.receiptDeposit)} por el recibo, más la comisión de red.
          Recuperás el depósito al retirar todos tus créditos o si la plataforma cancela la campaña.
        </p>
      </div>

      <button
        type="button"
        onClick={buy}
        disabled={principal === 0n || purchase.busy}
        className="mt-space-xs min-h-[48px] w-full border-2 border-primary-container bg-primary-container font-label-lg text-label-lg text-on-primary transition-colors hover:border-primary hover:bg-primary disabled:opacity-50"
      >
        Comprar créditos
      </button>
      <TransactionStatus notice={purchase.notice} hash={purchase.hash} />
    </section>
  );
}
