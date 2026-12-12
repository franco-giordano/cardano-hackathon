import { describe, expect, it } from "vitest";

import {
  bonusBps,
  creditsFor,
  failedRefund,
  installmentSchedule,
  paymentStep,
  protocolFee,
  type Rate,
  merchantPayout,
} from "./math.js";

// Offline: the campaign arithmetic is pure. The worked example is Marta's café
// from the design (goal 2,000, 25 % bonus, 4 % fee), in whole units.
const MARTA: Rate = { num: 125n, den: 100n };

/** A small deterministic generator, so the property checks are repeatable. */
function random(seed: number): (max: bigint) => bigint {
  let state = BigInt(seed);
  return (max) => {
    state = (state * 6364136223846793005n + 1442695040888963407n) % 2n ** 64n;
    return (state >> 16n) % max;
  };
}

describe("credits for a payment", () => {
  it("gives Lucía 50 credits for 40", () => {
    expect(creditsFor(40n, MARTA)).toBe(50n);
  });

  it("floors, in favour of the campaign", () => {
    expect(creditsFor(7n, MARTA)).toBe(8n); // 8.75
    expect(creditsFor(1n, { num: 1n, den: 3n })).toBe(0n);
  });

  it("mints nothing for nothing", () => {
    expect(creditsFor(0n, MARTA)).toBe(0n);
  });

  it("rejects a negative payment and a non-positive rate", () => {
    expect(() => creditsFor(-1n, MARTA)).toThrow(RangeError);
    expect(() => creditsFor(1n, { num: 0n, den: 100n })).toThrow(RangeError);
    expect(() => creditsFor(1n, { num: 125n, den: 0n })).toThrow(RangeError);
  });

  it("never pays more credits for less money", () => {
    const next = random(1);
    for (let i = 0; i < 500; i++) {
      const rate = { num: next(500n) + 1n, den: next(500n) + 1n };
      const payment = next(10n ** 12n);
      expect(creditsFor(payment + 1n, rate)).toBeGreaterThanOrEqual(
        creditsFor(payment, rate),
      );
    }
  });
});

describe("bonus", () => {
  it("reads 125/100 as 25 %", () => {
    expect(bonusBps(MARTA)).toBe(2500n);
    expect(bonusBps({ num: 5n, den: 4n })).toBe(2500n);
  });

  it("is zero at par and negative below it", () => {
    expect(bonusBps({ num: 1n, den: 1n })).toBe(0n);
    expect(bonusBps({ num: 9n, den: 10n })).toBeLessThan(0n);
  });
});

describe("delivery schedule of a receipt", () => {
  const SETTLED = 1_800_000_000_000;
  const WEEK = 604_800_000;
  const terms = { bonusBps: 2500n, installments: 2, intervalMs: WEEK, firstDelayMs: 0 };

  it("splits Lucía's 50 credits into two deliveries a week apart", () => {
    expect(installmentSchedule(40_000_000n, terms, SETTLED)).toEqual([
      { at: SETTLED, credits: 25_000_000n, cumulative: 25_000_000n },
      { at: SETTLED + WEEK, credits: 25_000_000n, cumulative: 50_000_000n },
    ]);
  });

  it("holds the first delivery back by the first delay", () => {
    const delayed = installmentSchedule(40_000_000n, { ...terms, firstDelayMs: 3 * WEEK }, SETTLED);
    expect(delayed.map(({ at }) => at)).toEqual([SETTLED + 3 * WEEK, SETTLED + 4 * WEEK]);
  });

  it("lets the last delivery absorb the rounding", () => {
    // 80 at 25 % is 100 credits; a third of that does not divide.
    const thirds = installmentSchedule(80n, { ...terms, installments: 3 }, SETTLED);
    expect(thirds.map(({ credits }) => credits)).toEqual([33n, 33n, 34n]);
    expect(thirds.map(({ cumulative }) => cumulative)).toEqual([33n, 66n, 100n]);
  });

  it("floors the face value like the receipt does", () => {
    // 7 at 25 % is 8.75: the receipt is worth 8.
    expect(installmentSchedule(7n, { ...terms, installments: 1 }, SETTLED)).toEqual([
      { at: SETTLED, credits: 8n, cumulative: 8n },
    ]);
  });

  it("rejects terms the campaign validator would not open", () => {
    expect(() => installmentSchedule(-1n, terms, SETTLED)).toThrow(RangeError);
    expect(() => installmentSchedule(1n, { ...terms, bonusBps: -1n }, SETTLED)).toThrow(RangeError);
    expect(() => installmentSchedule(1n, { ...terms, installments: 0 }, SETTLED)).toThrow(RangeError);
    expect(() => installmentSchedule(1n, { ...terms, installments: 1.5 }, SETTLED)).toThrow(RangeError);
    expect(() => installmentSchedule(1n, { ...terms, intervalMs: 0 }, SETTLED)).toThrow(RangeError);
    expect(() => installmentSchedule(1n, { ...terms, firstDelayMs: -1 }, SETTLED)).toThrow(RangeError);
  });

  it("adds up to the face value, with no delivery below zero", () => {
    const next = random(6);
    for (let i = 0; i < 500; i++) {
      const principal = next(10n ** 12n);
      const bonus = next(5_001n);
      const schedule = installmentSchedule(principal, {
        bonusBps: bonus, installments: Number(next(12n)) + 1, intervalMs: 1000, firstDelayMs: 0,
      }, SETTLED);
      const total = schedule.reduce((sum, { credits }) => sum + credits, 0n);
      expect(total).toBe((principal * (10_000n + bonus)) / 10_000n);
      expect(schedule.every(({ credits }) => credits >= 0n)).toBe(true);
    }
  });

  it("unlocks what the validator lets a delivery claim at any moment", () => {
    // The Deliver rule of on-chain/lib/campaign/rules.ak, for a transaction
    // whose validity starts at `lower`.
    function claimedOnChain(
      principal: bigint, t: typeof terms, settledAt: bigint, lower: bigint,
    ): bigint | null {
      const firstAt = settledAt + BigInt(t.firstDelayMs);
      if (lower < firstAt) return null;
      const face = (principal * (10_000n + t.bonusBps)) / 10_000n;
      const elapsed = 1n + (lower - firstAt) / BigInt(t.intervalMs);
      const installments = elapsed < BigInt(t.installments) ? elapsed : BigInt(t.installments);
      return (face * installments) / BigInt(t.installments);
    }

    const next = random(7);
    for (let i = 0; i < 500; i++) {
      const principal = next(10n ** 12n);
      const t = {
        bonusBps: next(5_001n), installments: Number(next(12n)) + 1,
        intervalMs: Number(next(10n ** 9n)) + 1, firstDelayMs: Number(next(10n ** 9n)),
      };
      const span = t.firstDelayMs + (t.installments + 1) * t.intervalMs;
      const lower = SETTLED + Number(next(BigInt(span)));
      const unlocked = installmentSchedule(principal, t, SETTLED).filter(({ at }) => at <= lower);
      expect(unlocked.at(-1)?.cumulative ?? null).toBe(
        claimedOnChain(principal, t, BigInt(SETTLED), BigInt(lower)),
      );
    }
  });
});

describe("protocol fee", () => {
  it("takes 4 % of 2,000 and vests the other 1,920", () => {
    expect(protocolFee(2000n, 400n)).toBe(80n);
    expect(merchantPayout(2000n, 400n)).toBe(1920n);
  });

  it("floors, in favour of the merchant", () => {
    expect(protocolFee(999n, 400n)).toBe(39n); // 39.96
    expect(merchantPayout(999n, 400n)).toBe(960n);
  });

  it("splits the raise with nothing lost", () => {
    const next = random(2);
    for (let i = 0; i < 500; i++) {
      const raised = next(10n ** 15n);
      const feeBps = next(10_001n);
      expect(protocolFee(raised, feeBps) + merchantPayout(raised, feeBps)).toBe(raised);
    }
  });

  it("rejects a fee outside 0 to 100 %", () => {
    expect(() => protocolFee(100n, -1n)).toThrow(RangeError);
    expect(() => protocolFee(100n, 10_001n)).toThrow(RangeError);
  });
});

describe("refund of a failed campaign", () => {
  it("returns Lucía her 40 for her 50 credits", () => {
    expect(failedRefund(50n, MARTA)).toBe(40n);
  });

  it("is exact for payments on the step grid", () => {
    expect(paymentStep(MARTA)).toBe(4n);
    const next = random(3);
    for (let i = 0; i < 500; i++) {
      const rate = { num: next(500n) + 1n, den: next(500n) + 1n };
      const payment = next(10n ** 9n) * paymentStep(rate);
      expect(failedRefund(creditsFor(payment, rate), rate)).toBe(payment);
    }
  });

  it("never returns more than was paid, off the grid too", () => {
    expect(failedRefund(creditsFor(7n, MARTA), MARTA)).toBe(6n);
    const next = random(4);
    for (let i = 0; i < 500; i++) {
      const rate = { num: next(500n) + 1n, den: next(500n) + 1n };
      const payment = next(10n ** 12n);
      expect(failedRefund(creditsFor(payment, rate), rate)).toBeLessThanOrEqual(payment);
    }
  });

  it("keeps the campaign solvent however the buyers split their refunds", () => {
    const next = random(5);
    for (let round = 0; round < 100; round++) {
      const rate = { num: next(300n) + 100n, den: 100n };
      let raised = 0n;
      let refunded = 0n;
      for (let buyer = 0; buyer < 8; buyer++) {
        const payment = next(10n ** 9n);
        raised += payment;
        // Each buyer burns their credits in two arbitrary pieces.
        const credits = creditsFor(payment, rate);
        const first = next(credits + 1n);
        refunded += failedRefund(first, rate) + failedRefund(credits - first, rate);
      }
      expect(refunded).toBeLessThanOrEqual(raised);
    }
  });
});
