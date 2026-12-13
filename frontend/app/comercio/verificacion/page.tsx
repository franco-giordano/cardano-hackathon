import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { VerifyButton } from "@/components/verify-button";
import { Header, Tag, Page } from "@/components/header";
import { Icon } from "@/components/icon";
import { CheckList } from "@/components/reputation";
import { findCampaign, MY_SHOP } from "@/lib/campaigns";
import { CARD_STYLE, CARD_TITLE_STYLE, TITLE_STYLE } from "@/lib/styles";
import { formatPercent } from "@/lib/format";
import {
  reaches,
  MIN_EXTRA_BPS,
  missingChecks,
  CHECK_GROUPS,
  levelOf,
  LEVELS,
  LEVEL_NAME,
} from "@/lib/reputation";

export const metadata: Metadata = { title: "Verificación" };

// The checks the shop completes itself; the rest are earned over time.
const SELF_SERVICE = new Set(CHECK_GROUPS[0].checks.map((check) => check.key));
const TITLES = new Map(
  CHECK_GROUPS.flatMap((group) => group.checks).map((c) => [c.key, c.title]),
);

export default function Verification() {
  const campaign = findCampaign(MY_SHOP);
  if (!campaign) notFound();

  const passed = campaign.checks;
  const level = levelOf(passed);

  return (
    <>
      <Header right={<Tag>{campaign.shop}</Tag>} />
      <Page>
        <Link
          href="/comercio"
          transitionTypes={["nav-back"]}
          className="group flex items-center gap-space-xs self-start font-label-md text-label-md text-on-surface-variant transition-colors duration-200 hover:text-primary"
        >
          <Icon name="back" className="h-4 w-4 transition-transform duration-200 ease-out-quart group-hover:-translate-x-0.5" />
          Tu comercio
        </Link>

        <section className="flex flex-col gap-space-sm">
          <h1 className={TITLE_STYLE}>
            Tu reputación
          </h1>
          <p className="text-on-surface-variant">
            Cuanto más sepan tus clientes de vos, menos extra tenés que darles
            para que te adelanten la plata.
          </p>
        </section>

        <section
          aria-label="Niveles"
          className="flex flex-col gap-space-xs rounded-card bg-surface-container-lowest p-space-sm"
        >
          {LEVELS.map((step) => {
            const current = step === level;
            const missing = missingChecks(step, passed).length;
            return (
              <div
                key={step}
                className={`flex flex-col gap-space-xs rounded-field p-space-md ${
                  current ? "bg-primary-container text-on-primary-container" : "text-on-surface-variant"
                }`}
              >
                <div className="flex items-baseline justify-between gap-space-sm">
                  <h2 className={`font-headline-sm text-headline-sm ${current ? "text-primary" : "text-on-surface"}`}>
                    {LEVEL_NAME[step]}
                  </h2>
                  <span className="shrink-0 font-label-md text-label-md">
                    {current
                      ? "Tu nivel"
                      : reaches(level, step)
                        ? "Ya lo pasaste"
                        : missing === 1
                          ? "Te falta 1 paso"
                          : `Te faltan ${missing} pasos`}
                  </span>
                </div>
                <p className="font-body-sm text-body-sm tabular-nums">
                  Tenés que dar al menos {formatPercent(MIN_EXTRA_BPS[step])} % de extra
                </p>
              </div>
            );
          })}
        </section>

        <section className={CARD_STYLE}>
          <h2 className={CARD_TITLE_STYLE}>
            Tus verificaciones
          </h2>
          <CheckList
            passed={passed}
            withDetail
            pending={(key) =>
              SELF_SERVICE.has(key) ? (
                <VerifyButton title={TITLES.get(key) ?? ""} />
              ) : null
            }
          />
        </section>
      </Page>
    </>
  );
}
