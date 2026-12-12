import type { OpeningTerms } from "./adelanto.js";

type SeedSchedule =
  | { vestingDurationSeconds: number; vestingDelaySeconds: number }
  | { installments: number; intervalSeconds: number };

/**
 * One campaign of the web demo, as written in the seed file. Amounts are in
 * ADA so the file reads like the screens it fills.
 */
export type SeedCampaign = {
  /** Names the published deployment file, and the campaign in the web URL. */
  id: string;
  /** What the web shows about the shop. Published as is, next to the deployment. */
  presentation: Record<string, unknown>;
  terms: {
    targetAda: number;
    /** The most the campaign accepts, or null for no limit. */
    capAda: number | null;
    bonusBps: number;
    /** How long the campaign takes contributions, counted from its opening. */
    closesInHours: number;
  } & SeedSchedule;
  /** What a demo buyer contributes right after the opening; 0 for nothing. */
  contributedAda: number;
};

const campaignId = /^[a-z0-9][a-z0-9-]{0,79}$/;
const positiveWhole = (value: number) => Number.isSafeInteger(value) && value > 0;

function vestingTimes(terms: SeedSchedule) {
  if ("vestingDurationSeconds" in terms) {
    const vestingDurationMs = terms.vestingDurationSeconds * 1000;
    const vestingDelayMs = terms.vestingDelaySeconds * 1000;
    if (!positiveWhole(terms.vestingDurationSeconds) || !Number.isSafeInteger(terms.vestingDelaySeconds) ||
        terms.vestingDelaySeconds < 0 || !positiveWhole(vestingDurationMs + vestingDelayMs)) {
      throw new Error("vestingDurationSeconds must be positive and vestingDelaySeconds nonnegative, both whole and in range");
    }
    return { vestingDurationMs, vestingDelayMs };
  }

  const vestingDurationMs = terms.installments * terms.intervalSeconds * 1000;
  if (!positiveWhole(terms.installments) || !positiveWhole(terms.intervalSeconds) ||
      !positiveWhole(vestingDurationMs)) {
    throw new Error("installments and intervalSeconds must define a positive duration in range");
  }
  return { vestingDurationMs, vestingDelayMs: 0 };
}

/** ADA to lovelace. Rejects what is not a whole number of lovelace. */
export function lovelace(ada: number): bigint {
  // 1.1 * 1e6 is 1100000.0000000002 in floating point: round, then compare.
  const units = Math.round(ada * 1_000_000);
  if (!Number.isSafeInteger(units) || units < 0 || Math.abs(units - ada * 1_000_000) > 1e-3) {
    throw new Error(`${ada} is not an ADA amount`);
  }
  return BigInt(units);
}

/**
 * Check a parsed seed file and return its campaigns. `maxBonusBps` is the
 * limit of the Settings the campaigns will open under.
 */
export function parseSeed(raw: unknown, maxBonusBps: bigint): SeedCampaign[] {
  if (!Array.isArray(raw) || raw.length === 0) throw new Error("The seed file must be a list of campaigns");
  const seen = new Set<string>();
  return raw.map((entry: SeedCampaign, index) => {
    const label = typeof entry?.id === "string" ? entry.id : `campaign ${index + 1}`;
    const fail = (problem: string): never => {
      throw new Error(`Seed ${label}: ${problem}`);
    };
    const amount = (value: unknown, name: string): bigint => {
      if (typeof value !== "number") fail(`${name} must be a number of ADA`);
      try {
        return lovelace(value as number);
      } catch {
        return fail(`${name} must be a number of ADA`);
      }
    };

    if (typeof entry?.id !== "string" || !campaignId.test(entry.id)) {
      fail("id must be lowercase letters, digits and hyphens");
    }
    if (seen.has(entry.id)) fail("id is repeated");
    seen.add(entry.id);
    if (typeof entry.presentation !== "object" || entry.presentation === null) fail("presentation is missing");
    const terms = entry.terms ?? fail("terms are missing");
    const target = amount(terms.targetAda, "targetAda");
    const cap = terms.capAda === null ? null : amount(terms.capAda, "capAda");
    const contributed = amount(entry.contributedAda, "contributedAda");
    if (target === 0n || cap === 0n) fail("targetAda and capAda must be positive");
    if (!Number.isSafeInteger(terms.bonusBps) || terms.bonusBps < 0 || BigInt(terms.bonusBps) > maxBonusBps) {
      fail(`bonusBps must be between 0 and ${maxBonusBps}`);
    }
    if (typeof terms.closesInHours !== "number" || !(terms.closesInHours > 0) || !positiveWhole(Math.round(terms.closesInHours * 3_600_000))) {
      fail("closesInHours must be positive");
    }
    try {
      vestingTimes(terms);
    } catch (error) {
      fail((error as Error).message);
    }
    if (cap !== null && contributed > cap) fail("contributedAda exceeds capAda");
    return entry;
  });
}

/** The opening terms of a seed campaign that opens at `now` (POSIX ms). */
export function seedTerms(seed: SeedCampaign, now: number): Omit<OpeningTerms, "payout" | "reserve"> {
  const { terms } = seed;
  return {
    target: lovelace(terms.targetAda),
    cap: terms.capAda === null ? null : lovelace(terms.capAda),
    bonusBps: BigInt(terms.bonusBps),
    deadline: now + Math.round(terms.closesInHours * 3_600_000),
    ...vestingTimes(terms),
  };
}
