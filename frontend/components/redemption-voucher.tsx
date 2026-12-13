"use client";

import { useMemo, useState } from "react";
import QRCode from "qrcode";

import { parseUnits, formatCredits } from "@/lib/adelanto-live";
import { redemptionPath } from "@/lib/redemption-link";
import { BUTTON_STYLE, CARD_STYLE, LINK_STYLE } from "@/lib/styles";
import { TransactionStatus, useTransaction } from "./chain-hooks";

function qrPath(text: string) {
  const { modules } = QRCode.create(text, { errorCorrectionLevel: "M" });
  let path = "";
  for (let row = 0; row < modules.size; row++) {
    for (let column = 0; column < modules.size; column++) {
      if (modules.get(row, column)) path += `M${column} ${row}h1v1h-1z`;
    }
  }
  return { size: modules.size, path };
}

export function RedemptionVoucher({ campaignId, credits }: { campaignId: string; credits: bigint }) {
  const [amountText, setAmountText] = useState(() => formatCredits(credits < 1_000_000n ? credits : 1_000_000n));
  const tx = useTransaction();
  const amount = parseUnits(amountText);
  const valid = amount > 0n && amount <= credits;
  const link = tx.redemption ? `${window.location.origin}${redemptionPath(tx.redemption)}` : null;
  const qr = useMemo(() => link ? qrPath(link) : null, [link]);

  return (
    <section className={`${CARD_STYLE} animate-rise`}>
      {/* What the wallet holds, on the ink panel. */}
      <p className="flex flex-col rounded-field bg-inverse-surface p-space-md text-inverse-on-surface">
        <span className="font-label-md text-label-md text-white/70">Tenés disponibles</span>
        <strong className="font-headline-md text-headline-md tabular-nums">{formatCredits(credits)} créditos</strong>
      </p>
      <label htmlFor="redeem-amount" className="mt-space-xs font-label-lg text-label-lg text-on-surface">Créditos a canjear</label>
      <input
        id="redeem-amount" inputMode="decimal" autoComplete="off" value={amountText}
        onChange={(event) => setAmountText(event.target.value)}
        className="min-h-[64px] w-full rounded-field bg-surface-container px-space-md font-headline-lg text-headline-lg text-on-surface tabular-nums transition-colors duration-200 hover:bg-surface-container-high focus:bg-surface-container-lowest"
      />
      <p className="font-body-sm text-body-sm text-on-surface-variant">Usá una coma para los decimales. Vas a canjear {formatCredits(amount)} créditos.</p>
      <button type="button" className={BUTTON_STYLE.primary} disabled={!valid || tx.busy} aria-busy={tx.busy}
        onClick={() => tx.start(campaignId, "redeem", { amount: amount.toString() })}>
        Firmar canje
      </button>
      {qr && link && (
        // The code the shop scans: it arrives once the customer has signed.
        <div className="flex animate-rise flex-col items-center gap-space-sm rounded-field bg-surface-container-low p-space-md">
          <svg role="img" aria-label="Código de confirmación para el comercio" viewBox={`-4 -4 ${qr.size + 8} ${qr.size + 8}`}
            className="w-52 rounded-field bg-white text-black">
            <path d={qr.path} fill="currentColor" />
          </svg>
          <a href={link} className={`${LINK_STYLE} text-center break-all`}>Enlace para confirmar el canje</a>
        </div>
      )}
      <TransactionStatus notice={tx.notice} hash={tx.hash} />
    </section>
  );
}
