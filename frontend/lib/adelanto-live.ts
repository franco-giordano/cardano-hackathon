import type { CampaignPhoto } from "./campaign-media";
import { linearVested } from "cardano-hackathon-off-chain/math";

export type AdelantoNetwork = {
  name: string;
  networkId: number;
  localWallet: string | null;
};

/**
 * When the credits of a campaign vest, as the Linear Vesting validator counts
 * it: nothing up to `start`, everything from `end` on, and a straight line
 * between. Both are POSIX milliseconds.
 */
export type VestingSchedule = { start: number; end: number };

export type ChainCampaign = {
  id: string;
  shop: string;
  neighborhood: string;
  purpose: string;
  photos: CampaignPhoto[];
  status: "fundraising" | "settled" | "cancelled";
  target: string;
  raised: string;
  bonusBps: string;
  feeBps: string;
  deadline: number;
  /** When the campaign was settled; null while it is open or once cancelled. */
  settledAt: number | null;
  now: number;
  /**
   * How the credits of every contribution vest. Exact once the campaign is
   * settled. Until then it counts from the deadline, the earliest the
   * campaign can settle, so its dates are the earliest possible ones.
   */
  vesting: VestingSchedule;
  receiptDeposit: string;
  canContribute: boolean;
  receipts: ChainReceipt[];
  balance: string;
  isMerchant: boolean;
};

/**
 * One contribution of the connected wallet. While the campaign raises funds
 * it is the receipt. The settlement burns the receipt and locks its credits
 * in a vesting output, and from then on it is that output, until the wallet
 * has claimed everything and the output leaves the chain.
 */
export type ChainReceipt = {
  /** The receipt, or the vesting output a claim spends. It changes with every partial claim. */
  ref: string;
  principal: string;
  /** Everything the contribution gives, bonus included. */
  credits: string;
  /** What the wallet already claimed. */
  claimed: string;
  /** What is still locked, vested or not. */
  pending: string;
  /** What a claim would bring right now. */
  available: string;
};

export type AdelantoCatalog = {
  network: AdelantoNetwork;
  campaigns: ChainCampaign[];
};

export type AdelantoOperation = "contribute" | "settle" | "claim" | "redeem";

export type AdelantoSignRequest = {
  id: string;
  cbor: string;
  network: AdelantoNetwork;
  operation: AdelantoOperation | "open";
  shop: string;
  amount?: string;
};

export type AdelantoSubmission = {
  hash: string;
  status: "submitted" | "awaiting-merchant";
  campaign?: string;
};

export function adaToLovelace(ada: bigint): bigint {
  return ada * 1_000_000n;
}

const integers = new Intl.NumberFormat("es-AR");

export function parseUnits(text: string): bigint {
  const match = /^(\d{1,9})(?:,(\d{0,6}))?$/.exec(text.trim().replace(/\./g, ""));
  if (!match) return 0n;
  return adaToLovelace(BigInt(match[1])) + BigInt((match[2] ?? "").padEnd(6, "0"));
}

export function formatAda(lovelace: string | bigint, decimals?: number): string {
  return `${formatCredits(lovelace, decimals)} ADA`;
}

/**
 * An amount in atomic units as "1.234,5". It is exact unless `decimals` asks
 * for fewer than six places; then it is cut, never rounded up, so a summary
 * does not show more than there is.
 */
export function formatCredits(units: string | bigint, decimals = 6): string {
  const amount = BigInt(units);
  const fraction = (amount % 1_000_000n).toString().padStart(6, "0").slice(0, decimals).replace(/0+$/, "");
  return integers.format(amount / 1_000_000n) + (fraction ? `,${fraction}` : "");
}

// The 24-hour clock is asked for by name: some browsers write es-AR times on
// a 12-hour clock, and a deadline at "9:38" would not say which half of the day.
const DATE_TIME = {
  day: "numeric", month: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
} as const;
const dateTime = new Intl.DateTimeFormat("es-AR", DATE_TIME);

/** A moment on chain as a date and a time: "12/12/2026, 21:38". */
export function formatDateTime(ms: number): string {
  return dateTime.format(ms);
}

const day = new Intl.DateTimeFormat("es-AR", { day: "numeric", month: "numeric", year: "numeric" });
const shortDay = new Intl.DateTimeFormat("es-AR", { day: "numeric", month: "numeric" });

/** A day: "12/12/2026", or "12/12" where the year is plain from what surrounds it. */
export function formatDay(ms: number, short = false): string {
  return (short ? shortDay : day).format(ms);
}

/** One amount added over all the receipts a wallet holds in a campaign. */
export function sumReceipts(
  receipts: ChainReceipt[], field: "principal" | "credits" | "claimed" | "pending" | "available",
): bigint {
  return receipts.reduce((total, receipt) => total + BigInt(receipt[field]), 0n);
}

const DAY = 86_400_000;

/** The first instant of the day a moment falls on, in the browser's time zone. */
function startOfDay(ms: number, offset = 0): number {
  const date = new Date(ms);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset).getTime();
}

/** The last instant of the day a moment falls on. */
export function endOfDay(ms: number): number {
  return startOfDay(ms, 1) - 1;
}

/**
 * What a schedule has vested by `at` of the credits of several contributions.
 * Each one is cut on its own, as its vesting output is on chain, so the sum
 * is what the wallet can really hold by then.
 */
export function vestedBy(credits: (string | bigint)[], schedule: VestingSchedule, at: number): bigint {
  return credits.reduce<bigint>(
    (total, amount) => total + linearVested(BigInt(amount), schedule.start, schedule.end, at), 0n,
  );
}

/** What a schedule has unlocked once a day is over. */
export type DailyCredits = {
  /** The day's first instant and the next day's, in the browser's time zone. */
  from: number;
  to: number;
  credits: bigint;
};

/**
 * The credits a schedule has vested by the end of each day, from the day
 * before it starts, which ends with none, to the day it vests the last of
 * them. It is by day although the schedule moves every millisecond: what a
 * person asks is what they will have when the day is over. Days are counted
 * on the calendar, so one with a clock change still ends at midnight. Empty
 * only for a schedule too long to draw day by day.
 */
export function creditsByDay(credits: (string | bigint)[], schedule: VestingSchedule): DailyCredits[] {
  const { start, end } = schedule;
  const days: DailyCredits[] = [];
  for (let i = -1; startOfDay(start, i) <= end; i++) {
    if (days.length > 1100) return [];
    const to = startOfDay(start, i + 1);
    days.push({ from: startOfDay(start, i), to, credits: vestedBy(credits, schedule, to - 1) });
  }
  return days;
}

/**
 * The pace at which `total` credits vest, in one sentence, with the amounts
 * cut to `decimals`: "Unos 0,22 créditos por día, del 12/12/2026 al 5/2/2027."
 */
export function describePace(total: bigint, schedule: VestingSchedule, decimals?: number): string {
  const { start, end } = schedule;
  if (startOfDay(start) === startOfDay(end)) return `Todo se habilita el ${formatDay(start)}.`;
  // A schedule shorter than a day that crosses midnight has no day with more
  // than everything.
  const perDay = (total * BigInt(DAY)) / BigInt(end - start);
  return `Unos ${formatCredits(perDay < total ? perDay : total, decimals)} créditos por día, ` +
    `del ${formatDay(start)} al ${formatDay(end)}.`;
}

/**
 * What to say next to a schedule while the campaign is not settled: its dates
 * count from the close and move if the campaign settles later.
 */
export const ESTIMATED_DATES_NOTE =
  "Fechas estimadas: cuentan desde el cierre de la campaña y quedan fijas cuando se liquida.";

/** How long a schedule lasts, as "8 semanas" or "10 días"; null when it fits in a day. */
export function scheduleLength(schedule: VestingSchedule): string | null {
  const days = Math.round((schedule.end - schedule.start) / DAY);
  if (days < 1) return null;
  if (days % 7 === 0) return days === 7 ? "1 semana" : `${days / 7} semanas`;
  return days === 1 ? "1 día" : `${days} días`;
}

/** Past its deadline and not settled yet: anyone can settle it. */
export function readyToSettle(campaign: ChainCampaign): boolean {
  return campaign.status === "fundraising" && campaign.now >= campaign.deadline;
}

/**
 * The catalogue in two lists. A campaign stays open until it is settled or
 * cancelled, even past its deadline. The closed ones go from the latest to the
 * oldest: by settlement time, or by deadline for a cancelled one, which
 * records no time of its own.
 */
export function splitCampaigns(campaigns: ChainCampaign[]) {
  const endedAt = (campaign: ChainCampaign) => campaign.settledAt ?? campaign.deadline;
  return {
    open: campaigns.filter((campaign) => campaign.status === "fundraising"),
    closed: campaigns
      .filter((campaign) => campaign.status !== "fundraising")
      .sort((a, b) => endedAt(b) - endedAt(a)),
  };
}

export async function adelantoApi<T>(url = "", body?: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`/api/adelanto${url}`, {
    cache: "no-store",
    signal,
    ...(body === undefined ? {} : {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  });
  const json = await response.json();
  if (!response.ok) throw new Error(json.error ?? "No se pudo consultar la red.");
  return json;
}
