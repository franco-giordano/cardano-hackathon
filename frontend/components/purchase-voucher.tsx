"use client";

import { useState } from "react";
import { creditsFor } from "cardano-hackathon-off-chain/math";

import {
  adaToLovelace, describePace, scheduleLength, ESTIMATED_DATES_NOTE, parseUnits, formatAda, formatCredits,
  type ChainCampaign,
} from "@/lib/adelanto-live";
import { formatPercent } from "@/lib/format";
import { BUTTON_STYLE, CARD_SURFACE_STYLE, CHOICE_STYLE } from "@/lib/styles";
import { TransactionStatus, useTransaction } from "./chain-hooks";

const QUICK_AMOUNTS = [5n, 10n, 20n];

/**
 * The purchase: type what you put in, read what you get and how it reaches
 * you. What you get sits on the warm tint, the one place the card raises its
 * voice. The numbers come from the arithmetic the contract checks.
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
    <section aria-label="Comprar créditos" className={`flex flex-col gap-space-md ${CARD_SURFACE_STYLE}`}>
      <div className="flex flex-col gap-space-sm">
        <label htmlFor="amount" className="font-label-lg text-label-lg text-on-surface">
          Ponés
        </label>
        <div className="relative flex items-center">
          <span className="pointer-events-none absolute left-space-md font-headline-sm text-headline-sm text-on-surface-variant">
            ADA
          </span>
          <input
            id="amount"
            inputMode="decimal"
            autoComplete="off"
            value={amountText}
            disabled={purchase.busy}
            onChange={(e) => setAmountText(e.target.value)}
            className="min-h-[64px] w-full rounded-field bg-surface-container pr-space-md pl-[4.5rem] font-headline-lg text-headline-lg text-on-surface tabular-nums transition-colors duration-200 hover:bg-surface-container-high focus:bg-surface-container-lowest disabled:opacity-60"
          />
        </div>
        <p className="font-body-sm text-body-sm text-on-surface-variant">Usá una coma para los decimales. Vas a aportar {formatAda(principal)}.</p>
        <div className="grid grid-cols-3 gap-space-sm">
          {QUICK_AMOUNTS.map((quick) => (
            <button
              key={quick.toString()}
              type="button"
              aria-pressed={principal === adaToLovelace(quick)}
              disabled={purchase.busy}
              onClick={() => setAmountText(quick.toString())}
              className={CHOICE_STYLE[principal === adaToLovelace(quick) ? "on" : "off"]}
            >
              {formatAda(adaToLovelace(quick))}
            </button>
          ))}
        </div>
      </div>

      <div
        aria-live="polite"
        className="flex flex-col gap-space-xs rounded-field bg-primary-container p-space-md text-on-primary-container"
      >
        <span className="font-label-lg text-label-lg">Recibís</span>
        {/* Keyed by the amount: a new total steps in when the old one changes. */}
        <span key={credits.toString()} className="animate-tick font-display-lg text-display-lg text-primary tabular-nums">
          {formatCredits(credits)}
        </span>
        <p className="font-body-sm text-body-sm">
          en créditos para gastar en el local, un {formatPercent(extra)} % más
          por pagar antes
        </p>
      </div>

      {/* Outside the live region: a screen reader hears the total on every
          keystroke, not how it arrives. The campaign is still open, so the
          schedule counts from its close. */}
      <div className="flex flex-col gap-space-xs text-on-surface-variant">
        <span className="font-label-lg text-label-lg text-on-surface">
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
        aria-busy={purchase.busy}
        className={`${BUTTON_STYLE.primary} w-full`}
      >
        Comprar créditos
      </button>
      <TransactionStatus notice={purchase.notice} hash={purchase.hash} />
    </section>
  );
}
