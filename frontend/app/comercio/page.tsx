"use client";

import { useState } from "react";
import Link from "next/link";

import { useChainCampaigns } from "@/components/chain-hooks";
import { useWallet } from "@/components/wallet-context";
import { Header, Page } from "@/components/header";
import { RedemptionScanner } from "@/components/redemption-scanner";
import { Tabs } from "@/components/tabs";
import { readyToSettle, formatAda, formatDateTime, splitCampaigns } from "@/lib/adelanto-live";
import { BUTTON_STYLE, CARD_STYLE, CARD_TITLE_STYLE, GRID_STYLE, TITLE_STYLE } from "@/lib/styles";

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
        {state.step !== "connected" ? <p className="text-on-surface-variant">Conectá la billetera del comercio para ver sus campañas.</p> :
          loading ? <p role="status" className="animate-pulse text-on-surface-variant">Buscando tus campañas…</p> :
          error ? <p role="alert">{error}</p> :
          lists.open.length + lists.closed.length === 0 ? <p className="text-on-surface-variant">Esta billetera todavía no publicó campañas en esta red.</p> : (
            <>
              <Tabs
                label="Tus campañas"
                current={list}
                select={setList}
                options={(["open", "closed"] as const).map((key) => ({
                  key, name: LISTS[key].name, count: lists[key].length,
                }))}
              />
              {lists[list].length === 0 && <p className="animate-fade-in text-on-surface-variant">{LISTS[list].empty}</p>}
              <div className={GRID_STYLE}>
                {lists[list].map((campaign, i) => (
                  <section key={campaign.id} style={{ animationDelay: `${Math.min(i, 8) * 70}ms` }}
                    className={`${CARD_STYLE} animate-rise text-on-surface-variant`}>
                    <Link href={`/campana/${campaign.id}`} transitionTypes={["nav-forward"]}
                      className={`${CARD_TITLE_STYLE} self-start transition-colors duration-200 hover:text-primary`}>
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
        <p className="text-on-surface-variant">Para confirmar un canje, escaneá el QR del cliente o abrí el enlace que te comparte.</p>
        <RedemptionScanner />
      </Page>
    </>
  );
}
