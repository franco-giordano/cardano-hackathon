"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

import { GoalBar, Stamp } from "@/components/bars";
import { CampaignCover } from "@/components/campaign-cover";
import { useChainCampaigns } from "@/components/chain-hooks";
import { Header, Page } from "@/components/header";
import { Tabs } from "@/components/tabs";
import {
  readyToSettle, formatAda, formatDateTime, splitCampaigns, type ChainCampaign,
} from "@/lib/adelanto-live";
import { TITLE_STYLE } from "@/lib/styles";
import { formatPercent, formatTimeUntil } from "@/lib/format";

const FOOTER =
  "mt-space-xs flex flex-wrap items-center justify-between gap-space-sm border-t border-primary-container pt-space-sm";

function Card({ campaign, first, now }: { campaign: ChainCampaign; first: boolean; now: number | null }) {
  const progress = Number(BigInt(campaign.raised) * 100n / BigInt(campaign.target));
  const currentTime = Math.max(campaign.now, now ?? campaign.now);
  const openStatus = readyToSettle(campaign) ? "Ya se puede liquidar"
    : currentTime >= campaign.deadline ? "Fin de la recaudación"
    : campaign.canContribute ? "Abierta" : "Cupo completo";
  return (
    <article className="relative flex flex-col border border-primary-container bg-surface-container-lowest transition-colors hover:bg-surface-container-low">
      <CampaignCover photos={campaign.photos} shop={campaign.shop} eager={first}
        sizes="(min-width: 96rem) 26rem, (min-width: 80rem) 23rem, (min-width: 64rem) 31rem, (max-width: 28rem) 100vw, 28rem"
        className="aspect-[3/2] w-full border-b border-primary-container" />
      {/* The purpose takes the slack, so the cards of a row end on the same line. */}
      <div className="flex flex-1 flex-col gap-space-sm p-space-md">
        <div className="flex items-baseline justify-between gap-space-sm">
          <h2 className="font-headline-md text-headline-md text-primary">
            <Link href={`/campana/${campaign.id}`} className="after:absolute after:inset-0 after:z-[1]">
              {campaign.shop}
            </Link>
          </h2>
          <span className="shrink-0 font-label-md text-label-md text-primary-container">{campaign.neighborhood}</span>
        </div>
        {campaign.status === "fundraising" && (
          <time dateTime={new Date(campaign.deadline).toISOString()} title={formatDateTime(campaign.deadline)}
            className="font-label-md text-label-md text-primary">
            {formatTimeUntil(campaign.deadline, currentTime)}
          </time>
        )}
        <p className="flex-1">{campaign.purpose}</p>
        <GoalBar percent={progress} />
        <div className="flex items-center justify-between font-body-sm text-body-sm text-on-surface-variant">
          <span>{formatAda(campaign.raised)} de {formatAda(campaign.target)}</span>
          <span>{progress} %</span>
        </div>
        {campaign.status === "fundraising" ? (
          <div className={FOOTER}>
            <span className="font-headline-md text-headline-md text-stamp-red">
              {formatPercent(BigInt(campaign.bonusBps))} % más
            </span>
            <Stamp>{openStatus}</Stamp>
          </div>
        ) : (
          // A closed campaign sells nothing: the card says how it ended.
          <div className={FOOTER}>
            <span className="font-body-sm text-body-sm text-on-surface-variant">
              {campaign.deadline <= campaign.now ? "Cerró" : "Cerraba"} el {formatDateTime(campaign.deadline)}
              {" · "}ofrecía {formatPercent(BigInt(campaign.bonusBps))} % más
            </span>
            <Stamp>{campaign.status === "settled" ? "Liquidada" : "Cancelada"}</Stamp>
          </div>
        )}
      </div>
    </article>
  );
}

const LISTS = {
  open: { name: "Abiertas", empty: "No hay campañas abiertas en esta red." },
  closed: { name: "Cerradas", empty: "Todavía no hay campañas cerradas en esta red." },
} as const;

export default function Explore() {
  const { data, loading, error, refresh } = useChainCampaigns();
  const [list, setList] = useState<keyof typeof LISTS>("open");
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, []);
  const lists = data && splitCampaigns(data.campaigns);
  const campaigns = lists?.[list];
  return (
    <>
      <Header />
      <Page width="wide">
        <section className="flex flex-col gap-space-sm">
          <h1 className={TITLE_STYLE}>Comercios de tu barrio</h1>
          <p className="text-on-surface-variant">Comprá créditos hoy y llevate más en los comercios del barrio.</p>
          {data && <p className="font-label-md text-primary-container">{data.network.name}</p>}
        </section>
        <Tabs
          label="Campañas"
          current={list}
          select={setList}
          options={(["open", "closed"] as const).map((key) => ({
            key, name: LISTS[key].name, count: lists?.[key].length,
          }))}
        />
        <section aria-label={`Campañas ${LISTS[list].name.toLowerCase()}`} className="grid grid-cols-1 gap-gutter lg:grid-cols-2 xl:grid-cols-3">
          {loading && <p role="status" className="col-span-full">Cargando campañas…</p>}
          {error && <p role="alert" className="col-span-full">{error} <button type="button" className="underline" onClick={refresh}>Reintentar</button></p>}
          {campaigns?.length === 0 && <p className="col-span-full">{LISTS[list].empty}</p>}
          {campaigns?.map((campaign, i) => <Card key={campaign.id} campaign={campaign} first={i === 0} now={now} />)}
        </section>
      </Page>
    </>
  );
}
