"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { creditsFor, merchantPayout, protocolFee } from "cardano-hackathon-off-chain/math";

import { FEE_BPS } from "@/lib/campaigns";
import { MAX_CAMPAIGN_IMAGES } from "@/lib/campaign-media";
import { parseAmount, formatThousands, formatPercent } from "@/lib/format";
import { adelantoApi, adaToLovelace, formatAda, formatCredits } from "@/lib/adelanto-live";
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
import { signMessage, useWallet } from "./wallet-context";
import { BUTTON_STYLE, CARD_STYLE, CHOICE_STYLE, FIELD_STYLE, LINK_STYLE } from "@/lib/styles";
import { Icon } from "./icon";
import { photoDigest, PhotoFields, photoSelectionError, sendPhotoEdit, type PhotoSelection } from "./campaign-photo-fields";

const DAYS = [15, 30, 45];
const EXTRAS = [10, 15, 20, 25, 30];
const WEEKS = [4, 8, 12];
const EXAMPLE = 10_000_000n;

const field = FIELD_STYLE;
const label = "font-label-lg text-label-lg text-on-surface";

/**
 * A row of mutually exclusive choices, as pills. The choices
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
              className={`${CHOICE_STYLE[closed ? "locked" : option === selected ? "on" : "off"]} flex-col`}
            >
              {closed && <Icon name="lock" className="size-3.5 shrink-0" />}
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
    <section style={{ animationDelay: `${(number - 1) * 70}ms` }} className={`${CARD_STYLE} animate-rise`}>
      <h2 className="mb-space-xs flex items-center gap-space-sm font-headline-sm text-headline-sm text-on-surface">
        {/* The form is a sequence: each step carries its place in it. */}
        <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-full bg-primary-container font-label-lg text-label-lg text-on-primary-container tabular-nums">
          {number}
        </span>
        <span className="sr-only">{number}. </span>
        {title}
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
  const [target, setTarget] = useState(100n);
  const [days, setDays] = useState(30);
  const [extra, setExtra] = useState(Math.max(25, minimum));
  const [weeks, setWeeks] = useState(8);
  const [photos, setPhotos] = useState<(PhotoSelection & { id: string })[]>([]);

  const router = useRouter();
  const { network, state } = useWallet();
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<string>();
  const attempted = useRef<{ fields: string; id: string } | undefined>(undefined);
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
    for (const [index, { file, alt }] of photos.entries()) {
      const problem = file ? photoSelectionError(file, alt) : "Elegí un archivo o quitá esta foto.";
      if (problem) return `Foto ${index + 1}. ${problem}`;
    }
    return null;
  }

  async function publish() {
    const problem = validate();
    setError(problem);
    if (problem || busy) return;
    if (state.step !== "connected") {
      setError("Conectá tu billetera para enviar la solicitud.");
      return;
    }
    const { address, wallet } = state.connection;
    setBusy(true);
    try {
      if (!network || await wallet.getNetworkId() !== network.networkId) {
        throw new Error("Seleccioná la red de Adelanto en tu billetera y volvé a conectar.");
      }
      if (await wallet.getChangeAddress() !== address) {
        throw new Error("Cambiaste de cuenta. Volvé a conectar tu billetera.");
      }
      const uploads = await Promise.all(photos.map(async ({ file, alt }) => {
        if (!file) throw new Error("Elegí un archivo para cada foto.");
        return { file, alt: alt.trim(), digest: await photoDigest(file) };
      }));
      if (new Set(uploads.map(({ digest }) => digest)).size !== uploads.length) {
        throw new Error("Quitá las fotos repetidas antes de enviar la solicitud.");
      }
      const fields = { shop, neighborhood, purpose, amount: targetLovelace.toString(), bonus: extra * 100, days, weeks, address,
        photos: uploads.map(({ alt, digest }) => ({ alt, digest })) };
      const snapshot = JSON.stringify(fields);
      if (attempted.current?.fields !== snapshot) attempted.current = { fields: snapshot, id: crypto.randomUUID() };
      const input = { ...fields, operation: "request-opening", id: attempted.current.id };
      const { expires, message } = await adelantoApi<{ expires: number; message: string }>("", input);
      setProgress("Confirmá la solicitud en tu billetera…");
      const proof = await signMessage(state.connection, message, address);
      const signed = { ...input, expires, proof };
      for (const [index, { file }] of uploads.entries()) {
        setProgress(`Subiendo foto ${index + 1} de ${uploads.length}…`);
        await sendPhotoEdit(signed, file);
      }
      setProgress(undefined);
      const { id } = await adelantoApi<{ id: string }>("", signed);
      router.replace(`/comercio/crear?solicitud=${id}`);
    } catch (error) {
      const failure = error as { message?: string; info?: string; code?: number };
      setError(failure.code === 2 ? "Se canceló la firma en la billetera." :
        failure.info || failure.message || "No se pudo enviar la solicitud.");
      setProgress(undefined);
      setBusy(false);
    }
  }

  return (
    <div className="grid items-start gap-space-lg lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <div className="grid gap-space-md xl:grid-cols-2">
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
        </Step>

        <Step number={2} title="Cuánto necesitás">
          <label className="flex flex-col gap-space-sm">
            <span className={label}>Meta</span>
            <span className="relative flex items-center">
              <span className="pointer-events-none absolute left-space-md font-headline-sm text-headline-sm text-on-surface-variant">
                ADA
              </span>
              <input
                inputMode="numeric"
                autoComplete="off"
                value={formatThousands(target)}
                onChange={(e) => setTarget(parseAmount(e.target.value, 1_000_000_000n))}
                className="min-h-[64px] w-full rounded-field bg-surface-container pr-space-md pl-[4.5rem] font-headline-lg text-headline-lg text-on-surface tabular-nums transition-colors duration-200 hover:bg-surface-container-high focus:bg-surface-container-lowest"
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
                className={`${LINK_STYLE} self-start`}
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
        <section className={`${CARD_STYLE} min-w-0 xl:col-span-2`}>
          <h2 className="font-headline-sm text-headline-sm text-on-surface">Fotos del comercio</h2>
          <p className="font-body-sm text-body-sm text-on-surface-variant">
            Podés agregar hasta {MAX_CAMPAIGN_IMAGES} fotos. La primera será la portada cuando se publique la campaña.
          </p>
          {photos.length > 0 && (
            <div className="grid gap-space-md sm:grid-cols-2">
              {photos.map((photo, index) => (
                <fieldset key={photo.id} className="flex min-w-0 animate-fade-in flex-col gap-space-sm rounded-field bg-surface-container-low p-space-md">
                  <legend className="float-left mb-space-xs w-full font-label-lg text-label-lg text-on-surface">{index === 0 ? "Portada" : `Foto ${index + 1}`}</legend>
                  <PhotoFields value={photo} disabled={busy} onChange={value => setPhotos(previous =>
                    previous.map(item => item.id === photo.id ? { ...value, id: item.id } : item))} />
                  <button type="button" className={`${LINK_STYLE} self-start`} disabled={busy}
                    aria-label={index === 0 ? "Quitar portada" : `Quitar foto ${index + 1}`}
                    onClick={() => setPhotos(previous => previous.filter(item => item.id !== photo.id))}>
                    Quitar foto
                  </button>
                </fieldset>
              ))}
            </div>
          )}
          {photos.length < MAX_CAMPAIGN_IMAGES && (
            <button type="button" className={`${BUTTON_STYLE.secondary} self-start`} disabled={busy}
              onClick={() => setPhotos([...photos, { id: crypto.randomUUID(), file: null, alt: "" }])}>
              Agregar foto
            </button>
          )}
        </section>
      </div>
      <aside className="flex min-w-0 flex-col gap-space-md lg:sticky lg:top-[calc(68px+1.5rem)]">
        <section
          aria-live="polite"
          className="flex flex-col gap-space-sm rounded-card bg-primary-container p-space-lg text-on-primary-container"
        >
          <span className="font-label-lg text-label-lg">Quien pone {formatAda(EXAMPLE)} recibe</span>
          {/* Keyed by the amount: a new total steps in when the extra changes. */}
          <span key={exampleCredits.toString()} className="animate-tick font-headline-lg text-headline-lg text-primary tabular-nums">
            {formatCredits(exampleCredits)} en créditos
          </span>
          <span className="font-body-sm text-body-sm tabular-nums">
            de a poco durante {weeks} semanas: unos{" "}
            {formatCredits(exampleCredits / BigInt(weeks * 7), 2)} por día
          </span>
          <div className="flex flex-col gap-space-xs border-t border-primary/25 pt-space-sm font-body-sm text-body-sm tabular-nums">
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
          <button type="button" className={BUTTON_STYLE.primary} disabled={busy} aria-busy={busy} onClick={() => void publish()}>
            {busy ? "Enviando solicitud…" : "Enviar campaña a revisión"}
          </button>
          {progress && <p key={progress} role="status" className="animate-tick font-label-md text-label-md">{progress}</p>}
          <p className="font-body-sm text-body-sm text-on-surface-variant">
            La campaña queda pendiente hasta que Adelanto la apruebe y firmes la apertura.
          </p>
          {error && (
            <p role="alert" className="animate-fade-in rounded-field bg-error-container px-space-md py-space-sm font-label-md text-label-md text-on-error-container">
              {error}
            </p>
          )}
        </div>
      </aside>
    </div>
  );
}
