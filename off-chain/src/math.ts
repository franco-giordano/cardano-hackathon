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

/**
 * The payment that minted `credits`: `ceil(credits · den / num)`, the inverse
 * of `creditsFor`. It is exact for a rate of one credit or more per unit paid,
 * where no two payments mint the same credits. A settled campaign keeps only
 * the credits of each contribution, so this is how to read back its principal.
 * Below one credit per unit it gives the smallest payment that mints them.
 */
export function paymentFor(credits: bigint, rate: Rate): bigint {
  requireNonNegative("credits", credits);
  requireRate(rate);
  return (credits * rate.den + rate.num - 1n) / rate.num;
}

/**
 * Quantity of `total` a linear schedule has vested by `at`, with times in
 * POSIX milliseconds: `floor(total · (at − start) / (end − start))`, nothing
 * up to `start` and all of it from `end` on. It mirrors `vestedQuantity` of
 * `@contracts-library/meshjs`, and so `vested_quantity` of the Linear Vesting
 * validator that holds a settled campaign's credits.
 */
export function linearVested(total: bigint, start: number, end: number, at: number): bigint {
  requireNonNegative("total", total);
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start >= end) {
    throw new RangeError(`a linear schedule must end after it starts (got ${start} to ${end})`);
  }
  if (at <= start) return 0n;
  if (at >= end) return total;
  return (total * BigInt(Math.floor(at - start))) / BigInt(end - start);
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
