import type { Metadata } from "next";

import { Header, Page } from "@/components/header";
import { CampaignForm } from "@/components/campaign-form";
import { TITLE_STYLE } from "@/lib/styles";

export const metadata: Metadata = { title: "Crear campaña" };

export default function CreateCampaign() {
  return (
    <>
      <Header />
      <Page>
        <section className="flex flex-col gap-space-sm">
          <h1 className={TITLE_STYLE}>
            Creá tu campaña
          </h1>
          <p className="text-on-surface-variant">
            Tus clientes te adelantan la plata y vos les das un extra en consumo.
          </p>
        </section>
        <CampaignForm checks={[]} />
      </Page>
    </>
  );
}
