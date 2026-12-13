"use client";

import { useState } from "react";
import Link from "next/link";

import { useChainCampaigns } from "@/components/chain-hooks";
import { useWallet } from "@/components/wallet-context";
import { Header, Page } from "@/components/header";
import { RedemptionScanner } from "@/components/redemption-scanner";
import { Tabs } from "@/components/tabs";
import { readyToSettle, formatAda, formatDateTime, splitCampaigns } from "@/lib/adelanto-live";
import { BUTTON_STYLE, GRID_STYLE, TITLE_STYLE } from "@/lib/styles";

const LISTS = {
  open: { name: "Abiertas", empty: "No tenés campañas abiertas en esta red." },
  closed: { name: "Cerradas", empty: "Todavía no cerraste ninguna campaña en esta red." },
} as const;

export default function ShopDashboard() {
  const { state } = useWallet();
  const { data, error, loading } = useChainCampaigns(undefined, true);
  const [list, setList] = useState<keyof typeof LISTS>("open");
  const lists = splitCampaigns(data?.campaigns.filter((campaign) => campaign.isMerchant) ?? []);
  return (
    <>
      <Header />
      <Page width="wide">
        <h1 className={TITLE_STYLE}>Tu comercio</h1>
        {state.step !== "connected" ? <p>Conectá la billetera del comercio para ver sus campañas.</p> :
          loading ? <p role="status">Buscando tus campañas…</p> :
          error ? <p role="alert">{error}</p> :
          lists.open.length + lists.closed.length === 0 ? <p>Esta billetera todavía no publicó campañas en esta red.</p> : (
            <>
              <Tabs
                label="Tus campañas"
                current={list}
                select={setList}
                options={(["open", "closed"] as const).map((key) => ({
                  key, name: LISTS[key].name, count: lists[key].length,
                }))}
              />
              {lists[list].length === 0 && <p>{LISTS[list].empty}</p>}
              <div className={GRID_STYLE}>
                {lists[list].map((campaign) => (
                  <section key={campaign.id} className="flex flex-col gap-space-sm border border-primary-container bg-surface-container-lowest p-space-md">
                    <Link href={`/campana/${campaign.id}`} className="font-headline-sm text-headline-sm underline">
                      {campaign.shop}
                    </Link>
                    {campaign.status === "cancelled" ? (
                      <p>
                        Se canceló con {formatAda(campaign.raised)} de {formatAda(campaign.target)} recaudados
                        y los aportes se reembolsaron.
                      </p>
                    ) : <p>Recaudaste {formatAda(campaign.raised)} de {formatAda(campaign.target)}.</p>}
                    {readyToSettle(campaign) && <p>El plazo venció: ya se puede liquidar desde la página de la campaña.</p>}
                    {campaign.settledAt !== null && (
                      <p>Se liquidó el {formatDateTime(campaign.settledAt)}. Desde entonces tus clientes retiran sus créditos a medida que se habilitan.</p>
                    )}
                  </section>
                ))}
              </div>
            </>
          )}
        <Link href="/comercio/crear" className={`${BUTTON_STYLE.primary} lg:self-start`}>Crear una campaña</Link>
        <p>Para confirmar un canje, escaneá el QR del cliente o abrí el enlace que te comparte.</p>
        <RedemptionScanner />
      </Page>
    </>
  );
}
