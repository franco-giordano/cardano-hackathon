"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";

import { CampaignEditor } from "@/components/campaign-editor";
import { CampaignCover } from "@/components/campaign-cover";
import { BonusBadge, GoalBar, StatusChip } from "@/components/bars";
import { TransactionStatus, useChainCampaigns, useTransaction } from "@/components/chain-hooks";
import { Header, Page } from "@/components/header";
import { Icon } from "@/components/icon";
import { YourContribution } from "@/components/your-contribution";
import { PurchaseVoucher } from "@/components/purchase-voucher";
import { scheduleLength, formatAda, formatDateTime, type ChainCampaign } from "@/lib/adelanto-live";
import { BUTTON_STYLE, CARD_STYLE, CARD_TITLE_STYLE, LINK_STYLE } from "@/lib/styles";
import { formatPercent } from "@/lib/format";

function Content({ campaign, own, ownError, refresh }: {
  campaign: ChainCampaign;
  /** The same campaign as the connected wallet sees it, once that loads. */
  own?: ChainCampaign;
  ownError?: string;
  refresh: () => void;
}) {
  const progress = Number(BigInt(campaign.raised) * 100n / BigInt(campaign.target));
  const deadline = formatDateTime(campaign.deadline);
  const vestingLength = scheduleLength(campaign.vesting);
  const closed = campaign.now >= campaign.deadline;
  const settlement = useTransaction(refresh);
  const settlementCost = settlement.settlementReview?.settlementCost;
  const [confirmCancel, setConfirmCancel] = useState(false);

  // One column on a phone, in this order: the shop, the progress, the voucher,
  // your contribution, then how the credits arrive. From `lg` up the two
  // wrappers become the columns: what the campaign is and what you hold in it
  // on the left, what you do about it on the right. Below `lg` they are
  // `contents`, so the sections stack as one list in the order their `order`
  // gives.
  return (
    <div className="flex animate-fade-in flex-col gap-space-lg lg:grid lg:grid-cols-[minmax(0,1fr)_26rem] lg:items-start lg:gap-x-space-xl">
      <div className="contents lg:flex lg:flex-col lg:gap-space-lg">
        <section className="flex flex-col gap-space-md">
          <div className="relative">
            <CampaignCover key={campaign.id} photos={campaign.photos} shop={campaign.shop} eager
              sizes="(min-width: 96rem) 50rem, (min-width: 80rem) 42rem, (min-width: 64rem) 34rem, (max-width: 28rem) 100vw, 28rem"
              className="h-56 w-full rounded-card lg:aspect-[3/2] lg:h-auto" />
            {/* Out of the campaign, the way a phone's screen goes back. */}
            <Link href="/" transitionTypes={["nav-back"]} aria-label="Volver a Explorar"
              className="absolute top-space-sm left-space-sm z-10 grid size-10 place-items-center rounded-full bg-white/95 text-on-surface shadow-float transition-transform duration-200 ease-out-quart hover:-translate-x-0.5 hover:bg-white active:scale-90">
              <Icon name="back" className="size-5" />
            </Link>
          </div>
          <div className="flex flex-col gap-space-xs">
            <h1 className="font-headline-lg text-headline-lg text-on-surface lg:text-display-lg">{campaign.shop}</h1>
            <p className="flex items-center gap-1 font-label-md text-label-md text-on-surface-variant">
              <Icon name="pin" className="size-4" />
              {campaign.neighborhood}
            </p>
            <p className="mt-space-xs font-body-lg text-body-lg">{campaign.purpose}</p>
          </div>
        </section>

        {own?.isMerchant && <CampaignEditor key={own.id} campaign={own} refresh={refresh} />}

        {/* On a phone it follows the voucher; from `lg` up it takes the wide
            column, where its chart and its list have room. */}
        {campaign.status !== "cancelled" && (
          <YourContribution campaign={own} error={ownError} className="order-1 lg:order-none" />
        )}

        <section className={`${CARD_STYLE} order-last text-on-surface-variant lg:order-none`}>
          <h2 className={CARD_TITLE_STYLE}>Cómo te llegan los créditos</h2>
          <p>El comercio cobra al liquidarse la campaña, con una comisión del {formatPercent(BigInt(campaign.feeBps))} %.
            {" "}{vestingLength
              ? `Tus créditos se habilitan de a poco durante ${vestingLength}, desde la liquidación.`
              : "Tus créditos se habilitan el día en que se liquida la campaña."}
            {" "}Los retirás a tu billetera desde Mis créditos, cuando quieras.</p>
          <p className="flex gap-space-sm rounded-field bg-success-container p-space-md text-on-surface">
            <Icon name="protected" className="shrink-0 text-success" />
            <span>Si la plataforma cancela la campaña antes de liquidarla, recuperás tu aporte y el depósito del recibo.</span>
          </p>
          <p>Después de liquidar, el comercio se encarga de cumplir los canjes. La plataforma puede actualizar las reglas del contrato después de un plazo de espera.</p>
        </section>
      </div>

      <div className="contents lg:flex lg:flex-col lg:gap-space-lg">
        <section className={CARD_STYLE}>
          <div className="flex flex-wrap items-center justify-between gap-space-sm">
            <BonusBadge>+{formatPercent(BigInt(campaign.bonusBps))} % en créditos</BonusBadge>
            {campaign.status === "settled" && <StatusChip tone="closed">Liquidada</StatusChip>}
            {campaign.status === "cancelled" && <StatusChip tone="closed">Cancelada</StatusChip>}
          </div>
          <div className="mt-space-xs flex flex-wrap items-baseline justify-between gap-space-sm tabular-nums">
            <p className="text-on-surface-variant">
              <strong className="font-headline-md text-headline-md text-on-surface">{formatAda(campaign.raised)}</strong>
              {" "}de {formatAda(campaign.target)}
            </p>
            <span className="font-label-lg text-label-lg text-on-surface">{progress} %</span>
          </div>
          <GoalBar percent={progress} />
          <p className="flex items-center gap-1 font-body-sm text-body-sm text-on-surface-variant">
            <Icon name="clock" className="size-4 shrink-0" />
            Meta informativa. Cierre: {deadline}
          </p>
        </section>

        {campaign.canContribute && <PurchaseVoucher campaign={campaign} refresh={refresh} />}
        {campaign.status === "fundraising" && !campaign.canContribute && (
          <section className={CARD_STYLE}>
            <p>{closed ? "La campaña cerró. Ya se puede liquidar." : "La campaña alcanzó el monto máximo de recaudación."}</p>
            {closed && (settlementCost ? (
              <div className="flex animate-fade-in flex-col gap-space-sm" aria-live="polite">
                <p>Comisión de red {formatAda(settlementCost.fee)}. ADA adicional para las salidas {formatAda(settlementCost.topUp)}.</p>
                <p className="font-label-lg text-label-lg">Total a cubrir {formatAda(BigInt(settlementCost.fee) + BigInt(settlementCost.topUp))}.</p>
                <button type="button" className={BUTTON_STYLE.primary} disabled={settlement.busy} aria-busy={settlement.busy}
                  onClick={settlement.confirmSettlement}>Firmar liquidación</button>
                <button type="button" className={BUTTON_STYLE.secondary} onClick={settlement.dismissSettlementReview}>
                  Volver
                </button>
              </div>
            ) : (
              <button type="button" className={BUTTON_STYLE.primary} disabled={settlement.busy} aria-busy={settlement.busy}
                onClick={() => settlement.start(campaign.id, "settle")}>
                Revisar costo de liquidación
              </button>
            ))}
          </section>
        )}
        {campaign.status === "cancelled" && !!own?.receipts.length && (
          <Link href="/mis-creditos" className={BUTTON_STYLE.secondary}>Solicitar reembolso</Link>
        )}
        {campaign.canCancel && (
          confirmCancel ? (
            <section className={`${CARD_STYLE} animate-fade-in`}>
              <p>La campaña se cerrará y los compradores podrán recuperar sus aportes.</p>
              <button type="button" className={BUTTON_STYLE.danger} disabled={settlement.busy} aria-busy={settlement.busy}
                onClick={async () => {
                  if (await settlement.start(campaign.id, "cancel")) setConfirmCancel(false);
                }}>
                Confirmar cancelación
              </button>
              <button type="button" className={BUTTON_STYLE.secondary} disabled={settlement.busy}
                onClick={() => setConfirmCancel(false)}>Volver</button>
            </section>
          ) : (
            <button type="button" className={BUTTON_STYLE.secondary} disabled={settlement.busy}
              onClick={() => setConfirmCancel(true)}>Cancelar campaña</button>
          )
        )}
        <TransactionStatus notice={settlement.notice} hash={settlement.hash} />
      </div>
    </div>
  );
}

function Loading() {
  return (
    <div aria-busy className="flex flex-col gap-space-lg lg:grid lg:grid-cols-[minmax(0,1fr)_26rem] lg:items-start lg:gap-x-space-xl">
      <p role="status" className="sr-only">Cargando la campaña…</p>
      <div className="flex flex-col gap-space-md">
        <div className="skeleton h-56 w-full rounded-card lg:aspect-[3/2] lg:h-auto" />
        <div className="skeleton h-9 w-2/3 rounded-full" />
        <div className="skeleton h-5 w-1/3 rounded-full" />
      </div>
      <div className="skeleton h-40 w-full rounded-card" />
    </div>
  );
}

function CampaignFromRoute() {
  const { id } = useParams<{ id: string }>();
  const { data, publicData, loading, error, refresh } = useChainCampaigns(id, true);
  // The answer asked with the wallet carries its receipts. Until it arrives,
  // or if it fails, the page shows what it already knows without a wallet.
  const own = data?.campaigns[0];
  const campaign = own ?? publicData?.campaigns[0];
  return (
    <>
        {!campaign && loading && <Loading />}
        {!campaign && error && <p role="alert">{error} <button type="button" className={LINK_STYLE} onClick={refresh}>Reintentar</button></p>}
        {campaign && <Content campaign={campaign} own={own} ownError={error} refresh={refresh} />}
    </>
  );
}

export default function CampaignPage() {
  return (
    <>
      <Header />
      <Page width="wide">
        <Suspense fallback={<Loading />}>
          <CampaignFromRoute />
        </Suspense>
      </Page>
    </>
  );
}
