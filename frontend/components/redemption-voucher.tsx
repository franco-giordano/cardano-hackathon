"use client";

import { useMemo, useState } from "react";
import QRCode from "qrcode";

import { parseUnits, formatCredits } from "@/lib/adelanto-live";
import { redemptionPath } from "@/lib/redemption-link";
import { BUTTON_STYLE } from "@/lib/styles";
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
    <section className="torn-edge-bottom mb-2 flex flex-col gap-space-md border-x border-t border-primary-container bg-secondary-container p-space-lg text-on-secondary-fixed">
      <p>Tenés {formatCredits(credits)} créditos disponibles.</p>
      <label htmlFor="redeem-amount" className="font-label-lg text-label-lg">Créditos a canjear</label>
      <input
        id="redeem-amount" inputMode="decimal" autoComplete="off" value={amountText}
        onChange={(event) => setAmountText(event.target.value)}
        className="min-h-[48px] border border-primary-container bg-surface px-space-md font-headline-md text-primary"
      />
      <p className="text-body-sm">Usá una coma para los decimales. Vas a canjear {formatCredits(amount)} créditos.</p>
      <button type="button" className={BUTTON_STYLE.primary} disabled={!valid || tx.busy}
        onClick={() => tx.start(campaignId, "redeem", { amount: amount.toString() })}>
        Firmar canje
      </button>
      {qr && link && (
        <>
          <a href={link} className="break-all underline">Enlace para confirmar el canje</a>
          <svg role="img" aria-label="Código de confirmación para el comercio" viewBox={`-4 -4 ${qr.size + 8} ${qr.size + 8}`}
            className="mx-auto w-48 bg-white text-black">
            <path d={qr.path} fill="currentColor" />
          </svg>
        </>
      )}
      <TransactionStatus notice={tx.notice} hash={tx.hash} />
    </section>
  );
}
