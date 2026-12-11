// The arithmetic of an Adelanto campaign: credits per payment, the protocol
// fee, and the two refunds. Pure bigint functions with no dependencies, so the
// transaction builders, the CLI and a frontend all compute the same numbers the
// `campaign` validator checks. Every division floors, as on chain.
//
// Amounts are in the campaign's base unit (lovelace on preprod). How much of a
// vesting has been released is the library's `vestedQuantity`
// (@contracts-library/meshjs); it is not repeated here.

/**
 * Credits minted per unit paid, as a fraction: `{ num: 125n, den: 100n }` is
 * 1.25 credits per unit, a 25 % bonus. Mirrors `rate_num` / `rate_den` in the
 * campaign datum.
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

/** Credits minted for a payment: `floor(payment · num / den)`. */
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
 * The smallest payment that converts with no rounding: any multiple of it
 * mints a whole number of credits, and burning those credits in a failed
 * campaign returns the payment to the last unit. Payments off this grid lose
 * less than one credit to the floor (see `failedRefund`).
 */
export function paymentStep(rate: Rate): bigint {
  requireRate(rate);
  return rate.den / gcd(rate.num, rate.den);
}

/** The protocol fee taken once, on activation: `floor(raised · feeBps / 10000)`. */
export function protocolFee(raised: bigint, feeBps: bigint): bigint {
  requireNonNegative("raised", raised);
  if (feeBps < 0n || feeBps > BPS) {
    throw new RangeError(`feeBps must be between 0 and ${BPS} (got ${feeBps})`);
  }
  return (raised * feeBps) / BPS;
}

/** What goes into the vesting on activation: everything raised minus the fee. */
export function vestingTotal(raised: bigint, feeBps: bigint): bigint {
  return raised - protocolFee(raised, feeBps);
}

/**
 * Refund for burning `credits` in a campaign that missed its goal:
 * `floor(credits · den / num)`, the inverse of `creditsFor`. It never exceeds
 * what was paid for those credits, and matches it exactly for payments on the
 * `paymentStep` grid.
 */
export function failedRefund(credits: bigint, rate: Rate): bigint {
  requireNonNegative("credits", credits);
  requireRate(rate);
  return (credits * rate.den) / rate.num;
}

/**
 * Refund for burning `credits` in a frozen campaign: their pro-rata share of
 * the refund pool, `floor(credits · pool / outstanding)`. The floor leaves the
 * remainder in the pool, so those who stay never end up with a smaller share.
 */
export function frozenRefund(
  credits: bigint,
  pool: bigint,
  outstanding: bigint,
): bigint {
  requireNonNegative("credits", credits);
  requireNonNegative("pool", pool);
  if (outstanding <= 0n) {
    throw new RangeError(`outstanding must be positive (got ${outstanding})`);
  }
  if (credits > outstanding) {
    throw new RangeError(
      `cannot burn ${credits} credits: only ${outstanding} are outstanding`,
    );
  }
  return (credits * pool) / outstanding;
}
