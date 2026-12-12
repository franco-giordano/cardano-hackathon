import { describe, expect, it } from "vitest";

import {
  bonusBps,
  creditsFor,
  failedRefund,
  linearVested,
  paymentStep,
  protocolFee,
  type Rate,
  merchantPayout,
  scheduleEnd,
  scheduleStart,
  unlockedAt,
} from "./math.js";
import { vestedQuantity } from "@contracts-library/meshjs";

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

describe("linear vesting", () => {
  const START = 1_800_000_000_000;
  const DAY = 86_400_000;
  const END = START + 56 * DAY;

  it("vests nothing at the start, half at the middle and all at the end", () => {
    expect(linearVested(50_000_000n, START, END, START)).toBe(0n);
    expect(linearVested(50_000_000n, START, END, START + 28 * DAY)).toBe(25_000_000n);
    expect(linearVested(50_000_000n, START, END, END)).toBe(50_000_000n);
  });

  it("holds at the ends outside the schedule", () => {
    expect(linearVested(50n, START, END, START - DAY)).toBe(0n);
    expect(linearVested(50n, START, END, END + DAY)).toBe(50n);
  });

  it("floors, in favour of the schedule", () => {
    // A third of the way through 100 credits is 33.33.
    expect(linearVested(100n, 0, 3, 1)).toBe(33n);
    expect(linearVested(100n, 0, 3, 2)).toBe(66n);
  });

  it("rejects a schedule that does not end after it starts, and a negative total", () => {
    expect(() => linearVested(1n, END, START, START)).toThrow(RangeError);
    expect(() => linearVested(1n, START, START, START)).toThrow(RangeError);
    expect(() => linearVested(-1n, START, END, START)).toThrow(RangeError);
  });

  it("matches the Contracts Library at any moment, and never goes back", () => {
    const next = random(6);
    for (let i = 0; i < 500; i++) {
      const total = next(10n ** 12n);
      const start = START + Number(next(10n ** 9n));
      const end = start + Number(next(10n ** 10n)) + 1;
      const at = start - 1000 + Number(next(BigInt(end - start + 2000)));
      expect(linearVested(total, start, end, at)).toBe(vestedQuantity(total, start, end, at));
      expect(linearVested(total, start, end, at + 1)).toBeGreaterThanOrEqual(linearVested(total, start, end, at));
    }
  });
});

describe("what a schedule has unlocked", () => {
  const SETTLED = 1_800_000_000_000;
  const DAY = 86_400_000;
  const weekly = { kind: "installments" as const, firstAt: SETTLED, intervalMs: 7 * DAY, installments: 2 };

  it("gives Lucía half of her 50 credits at settlement and the rest a week later", () => {
    expect(unlockedAt(50_000_000n, weekly, SETTLED - 1)).toBe(0n);
    expect(unlockedAt(50_000_000n, weekly, SETTLED)).toBe(25_000_000n);
    expect(unlockedAt(50_000_000n, weekly, SETTLED + 7 * DAY - 1)).toBe(25_000_000n);
    expect(unlockedAt(50_000_000n, weekly, SETTLED + 7 * DAY)).toBe(50_000_000n);
    expect(scheduleStart(weekly)).toBe(SETTLED);
    expect(scheduleEnd(weekly)).toBe(SETTLED + 7 * DAY);
  });

  it("lets the last installment absorb the rounding", () => {
    const thirds = { ...weekly, installments: 3 };
    expect([0, 1, 2].map((k) => unlockedAt(100n, thirds, SETTLED + k * 7 * DAY))).toEqual([33n, 66n, 100n]);
  });

  it("follows a linear schedule from its start to its end", () => {
    const linear = { kind: "linear" as const, start: SETTLED, end: SETTLED + 10 * DAY };
    expect(unlockedAt(100n, linear, SETTLED + 3 * DAY)).toBe(30n);
    expect(scheduleStart(linear)).toBe(SETTLED);
    expect(scheduleEnd(linear)).toBe(SETTLED + 10 * DAY);
  });

  it("rejects installments the campaign validator would not open", () => {
    expect(() => unlockedAt(-1n, weekly, SETTLED)).toThrow(RangeError);
    expect(() => unlockedAt(1n, { ...weekly, installments: 0 }, SETTLED)).toThrow(RangeError);
    expect(() => unlockedAt(1n, { ...weekly, installments: 1.5 }, SETTLED)).toThrow(RangeError);
    expect(() => unlockedAt(1n, { ...weekly, intervalMs: 0 }, SETTLED)).toThrow(RangeError);
  });

  it("unlocks what the validator lets a delivery claim at any moment", () => {
    // The Deliver rule of on-chain/lib/campaign/rules.ak, for a transaction
    // whose validity starts at `lower`, on a receipt worth `face`.
    function claimedOnChain(
      face: bigint, firstAt: bigint, interval: bigint, installments: bigint, lower: bigint,
    ): bigint {
      if (lower < firstAt) return 0n;
      const elapsed = 1n + (lower - firstAt) / interval;
      return (face * (elapsed < installments ? elapsed : installments)) / installments;
    }

    const next = random(7);
    for (let i = 0; i < 500; i++) {
      const face = next(10n ** 12n);
      const schedule = {
        kind: "installments" as const, firstAt: SETTLED + Number(next(10n ** 9n)),
        intervalMs: Number(next(10n ** 9n)) + 1, installments: Number(next(200n)) + 1,
      };
      const span = (schedule.installments + 1) * schedule.intervalMs;
      const lower = SETTLED + Number(next(10n ** 9n + BigInt(span)));
      expect(unlockedAt(face, schedule, lower)).toBe(claimedOnChain(
        face, BigInt(schedule.firstAt), BigInt(schedule.intervalMs), BigInt(schedule.installments), BigInt(lower),
      ));
      expect(unlockedAt(face, schedule, scheduleEnd(schedule))).toBe(face);
    }
  });

  it("makes one installment a day land on the linear schedule at every installment", () => {
    // What lets the web open campaigns with daily installments until the
    // validator vests linearly: the two agree whenever an installment unlocks.
    const next = random(8);
    for (let i = 0; i < 100; i++) {
      const face = next(10n ** 12n);
      const days = Number(next(120n)) + 1;
      const daily = { kind: "installments" as const, firstAt: SETTLED, intervalMs: DAY, installments: days };
      const linear = { kind: "linear" as const, start: SETTLED - DAY, end: scheduleEnd(daily) };
      for (let k = 0; k < days; k++) {
        const at = SETTLED + k * DAY;
        expect(unlockedAt(face, daily, at)).toBe(unlockedAt(face, linear, at));
      }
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
