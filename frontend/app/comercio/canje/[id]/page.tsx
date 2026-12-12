"use client";

import { useParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";

import { TransactionStatus, useTransaction } from "@/components/chain-hooks";
import { Header, Page } from "@/components/header";
import { adelantoApi, type AdelantoSignRequest, formatCredits } from "@/lib/adelanto-live";
import { BUTTON_STYLE, TITLE_STYLE } from "@/lib/styles";

function ConfirmFromRoute() {
  const { id } = useParams<{ id: string }>();
  const [signRequest, setSignRequest] = useState<AdelantoSignRequest>();
  const [error, setError] = useState<string>();
  const redemption = useTransaction();

  useEffect(() => {
    const controller = new AbortController();
    adelantoApi<AdelantoSignRequest>(`?draft=${encodeURIComponent(id)}`, undefined, controller.signal)
      .then(setSignRequest)
      .catch((cause: Error) => {
        if (!controller.signal.aborted) setError(cause.message);
      });
    return () => controller.abort();
  }, [id]);

  return (
    <>
        <h1 className={TITLE_STYLE}>Confirmar canje</h1>
        {error && <p role="alert">{error}</p>}
        {!signRequest && !error && <p role="status">Buscando el canje…</p>}
        {signRequest && (
          <section className="flex flex-col gap-space-sm">
            <p>{signRequest.shop} · {formatCredits(signRequest.amount ?? "0")} créditos</p>
            <button type="button" className={BUTTON_STYLE.primary} disabled={redemption.busy || !!redemption.hash}
              onClick={() => redemption.accept(signRequest)}>
              Firmar y confirmar el canje
            </button>
            <TransactionStatus notice={redemption.notice} hash={redemption.hash} />
          </section>
        )}
    </>
  );
}

export default function ConfirmRedemption() {
  return (
    <>
      <Header />
      <Page>
        <Suspense fallback={<p role="status">Buscando el canje…</p>}>
          <ConfirmFromRoute />
        </Suspense>
      </Page>
    </>
  );
}
