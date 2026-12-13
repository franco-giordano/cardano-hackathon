import { Suspense } from "react";
import { OpeningStatus } from "@/components/campaign-request-status";
import type { Metadata } from "next";

import { Header, Page } from "@/components/header";
import { CampaignForm } from "@/components/campaign-form";
import { TITLE_STYLE } from "@/lib/styles";

export const metadata: Metadata = { title: "Crear campaña" };

async function CampaignContent({ searchParams }: { searchParams: Promise<{ solicitud?: string }> }) {
  const { solicitud } = await searchParams;
  return typeof solicitud === "string" && solicitud ?
    <OpeningStatus key={solicitud} id={solicitud} /> : <CampaignForm checks={[]} />;
}

export default function CreateCampaign({ searchParams }: { searchParams: Promise<{ solicitud?: string }> }) {
  return (
    <>
      <Header />
      <Page width="wide">
        <section className="flex flex-col gap-space-sm">
          <h1 className={TITLE_STYLE}>
            Creá tu campaña
          </h1>
          <p className="text-on-surface-variant">
            Tus clientes te adelantan la plata y vos les das un extra en consumo.
          </p>
        </section>
        <Suspense fallback={<p>Cargando…</p>}>
          <CampaignContent searchParams={searchParams} />
        </Suspense>
      </Page>
    </>
  );
}
