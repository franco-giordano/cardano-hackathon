"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

import { BonusBadge, GoalBar, StatusChip } from "@/components/bars";
import { CampaignCover } from "@/components/campaign-cover";
import { useChainCampaigns } from "@/components/chain-hooks";
import { Header, Page } from "@/components/header";
import { Icon } from "@/components/icon";
import { Tabs } from "@/components/tabs";
import {
  readyToSettle, formatAda, formatDateTime, splitCampaigns, type ChainCampaign,
} from "@/lib/adelanto-live";
import { LINK_STYLE, TITLE_STYLE } from "@/lib/styles";
import { formatPercent, formatTimeUntil } from "@/lib/format";

const GRID = "grid grid-cols-1 gap-gutter lg:grid-cols-2 xl:grid-cols-3";
const META = "flex items-center gap-1 font-label-md text-label-md text-on-surface-variant";

/**
 * A campaign as the shop's card: the photo with what it gives on top, then
 * who it is, how far the raise is and how long it runs. The whole card is the
 * link, and it lifts under the pointer. `order` is its place in the list: the
 * cards arrive one after another.
 */
function Card({ campaign, order, now }: { campaign: ChainCampaign; order: number; now: number | null }) {
  const progress = Number(BigInt(campaign.raised) * 100n / BigInt(campaign.target));
  const currentTime = Math.max(campaign.now, now ?? campaign.now);
  const open = campaign.status === "fundraising";
  const openStatus = readyToSettle(campaign) ? "Ya se puede liquidar"
    : currentTime >= campaign.deadline ? "Fin de la recaudación"
    : campaign.canContribute ? "Abierta" : "Cupo completo";
  return (
    <article
      style={{ animationDelay: `${Math.min(order, 8) * 70}ms` }}
      className="group relative flex animate-rise flex-col overflow-hidden rounded-card bg-surface-container-lowest transition-[translate,box-shadow] duration-300 ease-out-quart hover:-translate-y-1 hover:shadow-lift has-[a:active]:translate-y-0 has-[a:active]:shadow-none"
    >
      <div className="relative">
        <CampaignCover photos={campaign.photos} shop={campaign.shop} eager={order === 0}
          sizes="(min-width: 96rem) 26rem, (min-width: 80rem) 23rem, (min-width: 64rem) 31rem, (max-width: 28rem) 100vw, 28rem"
          className="aspect-[3/2] w-full" />
        {open && (
          <BonusBadge className="pointer-events-none absolute top-space-sm left-space-sm z-[2] shadow-float">
            +{formatPercent(BigInt(campaign.bonusBps))} % en créditos
          </BonusBadge>
        )}
      </div>
      {/* The purpose takes the slack, so the cards of a row end on the same line. */}
      <div className="flex flex-1 flex-col gap-space-sm p-space-md">
        <div className="flex items-start justify-between gap-space-sm">
          <h2 className="font-headline-sm text-headline-sm text-on-surface">
            <Link href={`/campana/${campaign.id}`} transitionTypes={["nav-forward"]}
              className="transition-colors duration-200 after:absolute after:inset-0 after:z-[1] group-hover:text-primary">
              {campaign.shop}
            </Link>
          </h2>
          <StatusChip tone={open && (campaign.canContribute || readyToSettle(campaign)) ? "open" : "closed"}>
            {open ? openStatus : campaign.status === "settled" ? "Liquidada" : "Cancelada"}
          </StatusChip>
        </div>
        <div className="flex flex-wrap gap-x-space-md gap-y-space-xs">
          <span className={META}>
            <Icon name="pin" className="size-4" />
            {campaign.neighborhood}
          </span>
          {open && (
            <time dateTime={new Date(campaign.deadline).toISOString()} title={formatDateTime(campaign.deadline)}
              className={META}>
              <Icon name="clock" className="size-4" />
              {formatTimeUntil(campaign.deadline, currentTime)}
            </time>
          )}
        </div>
        <p className="flex-1 text-on-surface-variant">{campaign.purpose}</p>
        <GoalBar percent={progress} />
        <div className="flex items-baseline justify-between gap-space-sm font-body-sm text-body-sm text-on-surface-variant tabular-nums">
          <span><strong className="font-label-md text-label-md text-on-surface">{formatAda(campaign.raised)}</strong> de {formatAda(campaign.target)}</span>
          <span>{progress} %</span>
        </div>
        {!open && (
          // A closed campaign sells nothing: the card says how it ended.
          <p className="border-t border-outline-variant pt-space-sm font-body-sm text-body-sm text-on-surface-variant">
            {campaign.deadline <= campaign.now ? "Cerró" : "Cerraba"} el {formatDateTime(campaign.deadline)}.
            {" "}Ofrecía {formatPercent(BigInt(campaign.bonusBps))} % más.
          </p>
        )}
      </div>
    </article>
  );
}

/** The shape of a card while the campaigns load. */
function CardPlaceholder() {
  return (
    <div aria-hidden className="flex flex-col overflow-hidden rounded-card bg-surface-container-lowest">
      <div className="skeleton aspect-[3/2] w-full" />
      <div className="flex flex-col gap-space-sm p-space-md">
        <div className="skeleton h-6 w-2/3 rounded-full" />
        <div className="skeleton h-4 w-1/3 rounded-full" />
        <div className="skeleton h-4 w-full rounded-full" />
        <div className="skeleton h-2 w-full rounded-full" />
        <div className="skeleton h-4 w-1/2 rounded-full" />
      </div>
    </div>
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
          <p className="font-body-lg text-body-lg text-on-surface-variant">Comprá créditos hoy y llevate más en los comercios del barrio.</p>
          {data && (
            <p className="flex animate-fade-in items-center gap-space-sm self-start rounded-full bg-surface-container px-3 py-1 font-label-sm text-label-sm text-on-surface-variant">
              <span aria-hidden className="size-2 rounded-full bg-success" />
              {data.network.name}
            </p>
          )}
        </section>
        <Tabs
          label="Campañas"
          current={list}
          select={setList}
          options={(["open", "closed"] as const).map((key) => ({
            key, name: LISTS[key].name, count: lists?.[key].length,
          }))}
        />
        <section aria-label={`Campañas ${LISTS[list].name.toLowerCase()}`} aria-busy={loading} className={GRID}>
          {loading && (
            <>
              <p role="status" className="sr-only">Cargando campañas…</p>
              <CardPlaceholder />
              <CardPlaceholder />
              <CardPlaceholder />
            </>
          )}
          {error && <p role="alert" className="col-span-full">{error} <button type="button" className={LINK_STYLE} onClick={refresh}>Reintentar</button></p>}
          {campaigns?.length === 0 && <p className="col-span-full animate-fade-in text-on-surface-variant">{LISTS[list].empty}</p>}
          {campaigns?.map((campaign, i) => <Card key={campaign.id} campaign={campaign} order={i} now={now} />)}
        </section>
      </Page>
    </>
  );
}
