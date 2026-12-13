"use client";

import Link from "next/link";
import { useState } from "react";
import { creditsFor, merchantPayout, protocolFee } from "cardano-hackathon-off-chain/math";

import { FEE_BPS } from "@/lib/campaigns";
import { parseAmount, formatThousands, formatPercent } from "@/lib/format";
import { adaToLovelace, formatAda, formatCredits } from "@/lib/adelanto-live";
import {
  reaches,
  MIN_EXTRA_BPS,
  missingChecks,
  levelOf,
  levelForExtra,
  LEVELS,
  LEVEL_NAME,
  type CheckKey,
} from "@/lib/reputation";
import { TransactionStatus, useTransaction } from "./chain-hooks";
import { PhotoFields, photoSelectionError, uploadCampaignPhoto, type PhotoSelection } from "./campaign-editor";
import { useWallet } from "./wallet-context";
import { BUTTON_STYLE } from "@/lib/styles";
import { Icon } from "./icon";

const DAYS = [15, 30, 45];
const EXTRAS = [10, 15, 20, 25, 30];
const WEEKS = [4, 8, 12];
const EXAMPLE = 10_000_000n;

const field =
  "min-h-[48px] w-full border border-primary-container bg-surface px-space-md py-space-sm text-on-surface placeholder:text-outline";
const label = "font-label-lg text-label-lg text-on-surface";

/**
 * A row of mutually exclusive choices, as square toggle buttons. The choices
 * `locked` returns true for show a padlock and cannot be picked.
 */
function Choices<T extends number>({
  name,
  options,
  selected,
  select,
  show,
  locked,
}: {
  name: string;
  options: T[];
  selected: T;
  select: (option: T) => void;
  show: (option: T) => string;
  locked?: (option: T) => boolean;
}) {
  return (
    <fieldset className="flex flex-col gap-space-sm">
      <legend className={`${label} mb-space-sm`}>{name}</legend>
      <div
        className="grid gap-space-sm"
        style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
      >
        {options.map((option) => {
          const closed = locked?.(option) ?? false;
          return (
            <button
              key={option}
              type="button"
              disabled={closed}
              aria-pressed={option === selected}
              onClick={() => select(option)}
              className={`flex min-h-[48px] flex-col items-center justify-center border-2 font-label-md text-label-md tabular-nums transition-colors ${
                closed
                  ? "border-outline-variant bg-surface-container text-on-surface-variant"
                  : option === selected
                    ? "border-primary-container bg-primary-container text-on-primary"
                    : "border-primary-container bg-surface text-primary-container hover:bg-primary-container hover:text-on-primary"
              }`}
            >
              {closed && <Icon name="lock" className="h-4 w-4" />}
              {show(option)}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

function Step({
  number,
  title,
  children,
}: {
  number: number;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-space-md border border-primary-container bg-surface-container-lowest p-space-md">
      <h2 className="font-headline-md text-headline-md text-primary">
        {number}. {title}
      </h2>
      {children}
    </section>
  );
}

/**
 * Set up a campaign in four steps, with what it means for both sides.
 * `checks` are the checks the shop has passed: they decide how little
 * extra it may give.
 */
export function CampaignForm({
  checks,
}: {
  checks: readonly CheckKey[];
}) {
  const level = levelOf(checks);
  const minimum = Number(MIN_EXTRA_BPS[level] / 100n);
  // The next level up, whose lower extra this shop cannot give yet.
  const next = LEVELS.find((l) => !reaches(level, l));

  const [shop, setShop] = useState("");
  const [neighborhood, setNeighborhood] = useState("");
  const [purpose, setPurpose] = useState("");
  const [photo, setPhoto] = useState<PhotoSelection>({ file: null, alt: "" });
  const [photoNotice, setPhotoNotice] = useState<string>();
  const [target, setTarget] = useState(100n);
  const [days, setDays] = useState(30);
  const [extra, setExtra] = useState(Math.max(25, minimum));
  const [weeks, setWeeks] = useState(8);

  const opening = useTransaction();
  const { network, state } = useWallet();
  const [error, setError] = useState<string | null>(null);
  const targetLovelace = adaToLovelace(target);
  const rate = { num: BigInt(100 + extra), den: 100n };
  const fee = protocolFee(targetLovelace, FEE_BPS);
  const exampleCredits = creditsFor(EXAMPLE, rate);

  function extraLocked(option: number): boolean {
    const required = levelForExtra(BigInt(option * 100));
    return required === undefined || !reaches(level, required);
  }

  function validate(): string | null {
    if (shop.trim() === "") return "Escribí el nombre de tu comercio.";
    if (neighborhood.trim() === "") return "Escribí en qué barrio está.";
    if (purpose.trim() === "") return "Contá para qué vas a usar la plata.";
    if (target <= 0n) return "Escribí cuánta plata necesitás.";
    return photo.file ? photoSelectionError(photo.file, photo.alt) ?? null : null;
  }

  function publish() {
    const problem = validate();
    setError(problem);
    if (!problem) void opening.publish({
      shop, neighborhood, purpose, amount: targetLovelace.toString(), bonus: String(extra * 100),
      days: String(days), weeks: String(weeks),
    }, async (id, connection) => {
      if (!photo.file) return;
      setPhotoNotice("Confirmá la publicación de la foto en tu billetera…");
      try {
        await uploadCampaignPhoto(id, connection, photo);
        setPhotoNotice("Foto publicada.");
      } catch {
        setPhotoNotice("La campaña se publicó. Podés volver a subir la foto desde su presentación.");
      }
    });
  }

  return (
    <>
      <Step number={1} title="Para qué es">
        <label className="flex flex-col gap-space-sm">
          <span className={label}>Nombre del comercio</span>
          <input
            className={field}
            value={shop}
            onChange={(e) => setShop(e.target.value)}
            placeholder="Café Lo de Marta"
            autoComplete="organization"
          />
        </label>
        <label className="flex flex-col gap-space-sm">
          <span className={label}>Barrio</span>
          <input
            className={field}
            value={neighborhood}
            onChange={(e) => setNeighborhood(e.target.value)}
            placeholder="Palermo"
          />
        </label>
        <label className="flex flex-col gap-space-sm">
          <span className={label}>Para qué vas a usar la plata</span>
          <textarea
            className={field}
            rows={2}
            value={purpose}
            onChange={(e) => setPurpose(e.target.value)}
            placeholder="Para comprar una máquina de espresso nueva"
          />
        </label>
        {network?.localWallet && state.step === "connected" && (
          <PhotoFields value={photo} onChange={setPhoto} disabled={opening.busy || Boolean(opening.published)} />
        )}
      </Step>

      <Step number={2} title="Cuánto necesitás">
        <label className="flex flex-col gap-space-sm">
          <span className={label}>Meta</span>
          <span className="relative flex items-center">
            <span className="pointer-events-none absolute left-space-md font-headline-md text-headline-md text-primary">
              ADA
            </span>
            <input
              inputMode="numeric"
              autoComplete="off"
              value={formatThousands(target)}
              onChange={(e) => setTarget(parseAmount(e.target.value, 1_000_000_000n))}
              className="min-h-[56px] w-full border border-primary-container bg-surface pr-space-md pl-20 font-headline-lg text-headline-lg text-primary tabular-nums"
            />
          </span>
        </label>
        <Choices
          name="Días para juntarla"
          options={DAYS}
          selected={days}
          select={setDays}
          show={(d) => `${d}`}
        />
        <p className="font-body-sm text-body-sm text-on-surface-variant">
          Al liquidar la campaña, recibís lo recaudado de una vez.
        </p>
      </Step>

      <Step number={3} title="Qué extra das">
        <Choices
          name="Extra para quien compra"
          options={EXTRAS}
          selected={extra}
          select={setExtra}
          show={(e) => `${e} %`}
          locked={extraLocked}
        />
        <p className="font-body-sm text-body-sm text-on-surface-variant tabular-nums">
          Tu nivel es {LEVEL_NAME[level]}: tenés que dar al menos {minimum} %.
        </p>
        {next && (
          <>
            <p className="font-body-sm text-body-sm text-on-surface-variant tabular-nums">
              Con el nivel {LEVEL_NAME[next]} podés dar desde{" "}
              {formatPercent(MIN_EXTRA_BPS[next])} %. Te falta:{" "}
              {missingChecks(next, checks)
                .map((check) => check.title)
                .join(", ")}
              .
            </p>
            <Link
              href="/comercio/verificacion"
              className="self-start font-label-lg text-label-lg text-primary-container underline underline-offset-4"
            >
              Completá tus verificaciones para dar menos extra
            </Link>
          </>
        )}
      </Step>

      <Step number={4} title="Cómo lo reciben">
        <Choices
          name="Durante cuántas semanas"
          options={WEEKS}
          selected={weeks}
          select={setWeeks}
          show={(w) => `${w}`}
        />
        <p className="font-body-sm text-body-sm text-on-surface-variant">
          Los créditos les llegan a tus clientes de a poco, un poco cada día
          desde que se liquida la campaña. Así vuelven seguido y no te los
          canjean todos juntos.
        </p>
      </Step>

      <section
        aria-live="polite"
        className="torn-edge-bottom mb-2 flex flex-col gap-space-sm border-x border-t border-on-secondary-fixed bg-secondary-container p-space-lg text-on-secondary-fixed"
      >
        <span>Quien pone {formatAda(EXAMPLE)} recibe</span>
        <span className="font-headline-lg text-headline-lg text-stamp-red tabular-nums">
          {formatCredits(exampleCredits)} en créditos
        </span>
        <span className="font-body-sm text-body-sm tabular-nums">
          de a poco durante {weeks} semanas: unos{" "}
          {formatCredits(exampleCredits / BigInt(weeks * 7), 2)} por día
        </span>
        <div className="flex flex-col gap-space-xs border-t border-on-secondary-fixed pt-space-sm font-body-sm text-body-sm tabular-nums">
          <span>
            Vos recibís {formatAda(merchantPayout(targetLovelace, FEE_BPS))} si recaudás toda la meta
          </span>
          <span>
            Adelanto cobra {formatPercent(FEE_BPS)} % al liquidar la campaña ({formatAda(fee)} sobre la meta)
          </span>
          <span>Tenés {days} días para juntarla</span>
        </div>
      </section>

      <div className="flex flex-col gap-space-sm">
        {network?.localWallet ? (
          <button type="button" className={BUTTON_STYLE.primary} disabled={opening.busy || !!opening.published}
            onClick={publish}>
            Publicar campaña de prueba
          </button>
        ) : <p>La plataforma debe aprobar y publicar campañas en esta red.</p>}
        {error && <p role="alert">{error}</p>}
        <TransactionStatus notice={opening.notice} hash={opening.hash} />
        {photoNotice && <p role="status">{photoNotice}</p>}
        {opening.published && (
          <Link href={`/campana/${opening.published}`} className={BUTTON_STYLE.secondary}>Ver campaña publicada</Link>
        )}
      </div>
    </>
  );
}
