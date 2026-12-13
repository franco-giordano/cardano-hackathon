"use client";

import { Suspense } from "react";
import { useParams } from "next/navigation";

import { useChainCampaigns } from "@/components/chain-hooks";
import { useWallet } from "@/components/wallet-context";
import { Header, Page } from "@/components/header";
import { RedemptionVoucher } from "@/components/redemption-voucher";
import { TITLE_STYLE } from "@/lib/styles";

function RedeemFromRoute() {
  const { id } = useParams<{ id: string }>();
  const { state } = useWallet();
  const { data, loading, error } = useChainCampaigns(id, true);
  const campaign = data?.campaigns[0];
  return (
    <>
        <h1 className={TITLE_STYLE}>
          {campaign ? `Canjear en ${campaign.shop}` : "Canjear créditos"}
        </h1>
        {state.step !== "connected" ? <p className="text-on-surface-variant">Conectá la billetera que tiene los créditos.</p> :
          loading ? <p role="status" className="animate-pulse text-on-surface-variant">Consultando tus créditos…</p> :
          error ? <p role="alert">{error}</p> :
          campaign && BigInt(campaign.balance) > 0n
            ? <RedemptionVoucher key={campaign.id} campaignId={campaign.id} credits={BigInt(campaign.balance)} />
            : <p className="text-on-surface-variant">Todavía no tenés créditos disponibles para canjear en este comercio.</p>}
    </>
  );
}

export default function Redeem() {
  return (
    <>
      <Header />
      <Page>
        <Suspense fallback={<p role="status">Cargando tus créditos…</p>}>
          <RedeemFromRoute />
        </Suspense>
      </Page>
    </>
  );
}
