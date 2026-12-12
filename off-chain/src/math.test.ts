import { describe, expect, it } from "vitest";

import {
  bonusBps,
  BPS,
  creditsFor,
  failedRefund,
  linearVested,
  paymentFor,
  paymentStep,
  protocolFee,
  type Rate,
  merchantPayout,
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

describe("payment behind some credits", () => {
  it("reads Lucía's 40 back from her 50 credits", () => {
    expect(paymentFor(50n, MARTA)).toBe(40n);
    expect(paymentFor(0n, MARTA)).toBe(0n);
  });

  it("reads back a payment whose credits were floored", () => {
    expect(paymentFor(creditsFor(7n, MARTA), MARTA)).toBe(7n); // 8 credits, from 8.75
  });

  it("is exact for any payment at a bonus of zero or more", () => {
    const next = random(7);
    for (let i = 0; i < 500; i++) {
      const rate = { num: BPS + next(5001n), den: BPS };
      const payment = next(10n ** 12n);
      expect(paymentFor(creditsFor(payment, rate), rate)).toBe(payment);
    }
  });

  it("rejects negative credits and a non-positive rate", () => {
    expect(() => paymentFor(-1n, MARTA)).toThrow(RangeError);
    expect(() => paymentFor(1n, { num: 0n, den: 100n })).toThrow(RangeError);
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
