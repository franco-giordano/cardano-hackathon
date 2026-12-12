// Pure bigint arithmetic for Adelanto credits and fees. Amounts on chain
// are lovelace or atomic credit units. The legacy preview helpers below are
// kept for the prototype frontend and historical calculations.

/**
 * Credits minted per unit paid, as a fraction: `{ num: 125n, den: 100n }` is
 * 1.25 credits per unit, a 25 % bonus. Live campaigns derive the fraction
 * from the bonus in basis points.
 */
export type Rate = { num: bigint; den: bigint };

/** Basis points in 100 %. */
export const BPS = 10_000n;

function requireNonNegative(name: string, value: bigint): void {
  if (value < 0n) throw new RangeError(`${name} must not be negative (got ${value})`);
}

function requireRate(rate: Rate): void {
  if (rate.num <= 0n || rate.den <= 0n) {
    throw new RangeError(`rate must be positive (got ${rate.num}/${rate.den})`);
  }
}

function gcd(a: bigint, b: bigint): bigint {
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}

/** Total face value of credits for a payment: `floor(payment · num / den)`. */
export function creditsFor(payment: bigint, rate: Rate): bigint {
  requireNonNegative("payment", payment);
  requireRate(rate);
  return (payment * rate.num) / rate.den;
}

/**
 * The bonus a rate gives, in basis points (125/100 is 2500). Floored; zero or
 * negative when the rate gives no bonus. Compare with Settings' `max_bonus_bps`.
 */
export function bonusBps(rate: Rate): bigint {
  requireRate(rate);
  return ((rate.num - rate.den) * BPS) / rate.den;
}

/**
 * Legacy model. The smallest payment that converts with no rounding: any multiple of it
 * mints a whole number of credits, and burning those credits in a failed
 * campaign returns the payment to the last unit. Payments off this grid lose
 * less than one credit to the floor (see `failedRefund`).
 */
export function paymentStep(rate: Rate): bigint {
  requireRate(rate);
  return rate.den / gcd(rate.num, rate.den);
}

/** The terms of a campaign that decide how a receipt's credits are delivered. */
export type InstallmentTerms = {
  bonusBps: bigint;
  installments: number;
  intervalMs: number;
  firstDelayMs: number;
};

/** One delivery of a receipt's credits. */
export type Installment = {
  /** When it unlocks, in POSIX milliseconds. */
  at: number;
  /** The credits it adds. */
  credits: bigint;
  /** The credits unlocked once it has, this delivery included. */
  cumulative: bigint;
};

/**
 * Every delivery of a receipt, in order, with the arithmetic the validator
 * checks. The face value is `floor(principal · (10000 + bonusBps) / 10000)`.
 * Delivery `k` of `n` unlocks at `from + firstDelayMs + (k − 1) · intervalMs`
 * and brings the total to `floor(face · k / n)`, so the last one absorbs the
 * rounding. `from` is the settlement time. Before settlement pass the
 * deadline: settlement cannot come earlier, so the dates are the earliest
 * possible ones.
 */
export function installmentSchedule(
  principal: bigint,
  terms: InstallmentTerms,
  from: number,
): Installment[] {
  requireNonNegative("principal", principal);
  requireNonNegative("bonusBps", terms.bonusBps);
  const { installments, intervalMs, firstDelayMs } = terms;
  if (!Number.isSafeInteger(installments) || installments < 1) {
    throw new RangeError(`installments must be a positive integer (got ${installments})`);
  }
  if (!(intervalMs > 0) || !(firstDelayMs >= 0)) {
    throw new RangeError(`interval must be positive and first delay non-negative (got ${intervalMs}, ${firstDelayMs})`);
  }
  const face = creditsFor(principal, { num: BPS + terms.bonusBps, den: BPS });
  const schedule: Installment[] = [];
  let delivered = 0n;
  for (let k = 1; k <= installments; k++) {
    const cumulative = (face * BigInt(k)) / BigInt(installments);
    schedule.push({
      at: from + firstDelayMs + (k - 1) * intervalMs,
      credits: cumulative - delivered,
      cumulative,
    });
    delivered = cumulative;
  }
  return schedule;
}

/** The protocol fee taken once at settlement: `floor(raised · feeBps / 10000)`. */
export function protocolFee(raised: bigint, feeBps: bigint): bigint {
  requireNonNegative("raised", raised);
  if (feeBps < 0n || feeBps > BPS) {
    throw new RangeError(`feeBps must be between 0 and ${BPS} (got ${feeBps})`);
  }
  return (raised * feeBps) / BPS;
}

/** What the shop is paid at settlement: everything raised minus the fee. */
export function merchantPayout(raised: bigint, feeBps: bigint): bigint {
  return raised - protocolFee(raised, feeBps);
}

/**
 * Legacy model. Refund for burning `credits` in a campaign that missed its goal:
 * `floor(credits · den / num)`, the inverse of `creditsFor`. It never exceeds
 * what was paid for those credits, and matches it exactly for payments on the
 * `paymentStep` grid.
 */
export function failedRefund(credits: bigint, rate: Rate): bigint {
  requireNonNegative("credits", credits);
  requireRate(rate);
  return (credits * rate.den) / rate.num;
}
