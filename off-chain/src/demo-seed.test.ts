import { describe, expect, it } from "vitest";

import { lovelace, parseSeed, type SeedCampaign, seedTerms } from "./demo-seed.js";

const MAX_BONUS = 5000n;

function campaign(changes: Partial<SeedCampaign> = {}, terms: Partial<SeedCampaign["terms"]> = {}): SeedCampaign {
  return {
    id: "cafe-lo-de-marta",
    presentacion: { comercio: "Café Lo de Marta" },
    contributedAda: 40,
    ...changes,
    terms: {
      targetAda: 100, capAda: null, bonusBps: 2500, closesInHours: 24, installments: 2, intervalSeconds: 15,
      ...terms,
    },
  };
}

describe("demo seed", () => {
  it("converts ADA to whole lovelace", () => {
    expect(lovelace(40)).toBe(40_000_000n);
    expect(lovelace(0.5)).toBe(500_000n);
    expect(() => lovelace(0.0000001)).toThrow();
    expect(() => lovelace(-1)).toThrow();
  });

  it("accepts a well-formed seed and keeps it as written", () => {
    const seeds = [campaign(), campaign({ id: "pizzeria-la-nonna", contributedAda: 200 }, { capAda: 200 })];
    expect(parseSeed(seeds, MAX_BONUS)).toEqual(seeds);
  });

  it("turns seed terms into opening terms counted from the opening time", () => {
    const now = 1_800_000_000_000;
    expect(seedTerms(campaign({}, { capAda: 150, closesInHours: 0.5 }), now)).toEqual({
      target: 100_000_000n, cap: 150_000_000n, bonusBps: 2500n, deadline: now + 1_800_000,
      vestingDurationMs: 30_000, vestingDelayMs: 0,
    });
    expect(seedTerms(campaign(), now).cap).toBeNull();
  });

  it("accepts a linear vesting duration and delay directly", () => {
    const seed = campaign();
    seed.terms = {
      targetAda: 100, capAda: null, bonusBps: 2500, closesInHours: 24,
      vestingDurationSeconds: 45, vestingDelaySeconds: 5,
    };
    expect(parseSeed([seed], MAX_BONUS)).toEqual([seed]);
    expect(seedTerms(seed, 0)).toMatchObject({ vestingDurationMs: 45_000, vestingDelayMs: 5_000 });
    seed.terms.vestingDelaySeconds = -1;
    expect(() => parseSeed([seed], MAX_BONUS)).toThrow("vestingDelaySeconds");
  });

  it.each<[string, unknown]>([
    ["an empty list", []],
    ["something that is not a list", { id: "cafe" }],
    ["an id the web cannot route", [campaign({ id: "Café" })]],
    ["a repeated id", [campaign(), campaign()]],
    ["no presentation", [{ ...campaign(), presentacion: undefined }]],
    ["no terms", [{ ...campaign(), terms: undefined }]],
    ["a zero target", [campaign({}, { targetAda: 0 })]],
    ["a target that is not a number", [campaign({}, { targetAda: "100" as unknown as number })]],
    ["a bonus over the Settings limit", [campaign({}, { bonusBps: 5001 })]],
    ["a deadline in the past", [campaign({}, { closesInHours: 0 })]],
    ["no installments", [campaign({}, { installments: 0 })]],
    ["a fractional interval", [campaign({}, { intervalSeconds: 1.5 })]],
    ["a contribution over the cap", [campaign({ contributedAda: 201 }, { capAda: 200 })]],
    ["a negative contribution", [campaign({ contributedAda: -1 })]],
  ])("rejects %s", (_, raw) => {
    expect(() => parseSeed(raw, MAX_BONUS)).toThrow();
  });
});
