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
 * How the credits of a receipt unlock over time. All times are POSIX
 * milliseconds.
 *
 * `installments` is what the campaign validator checks today: `installments`
 * equal parts, the first at `firstAt` and one more every `intervalMs`.
 * `linear` is the schedule of the Contracts Library's linear vesting, which
 * the campaign is moving to: nothing at `start`, everything at `end`, and a
 * straight line between.
 */
export type ReleaseSchedule =
  | { kind: "installments"; firstAt: number; intervalMs: number; installments: number }
  | { kind: "linear"; start: number; end: number };

/**
 * Quantity of `total` a linear schedule has vested by `at`:
 * `floor(total · (at − start) / (end − start))`, nothing up to `start` and all
 * of it from `end` on. It mirrors `vestedQuantity` of
 * `@contracts-library/meshjs`, and so `vested_quantity` of the validator.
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

function requireSchedule(schedule: ReleaseSchedule): void {
  if (schedule.kind === "linear") return;
  const { installments, intervalMs, firstAt } = schedule;
  if (!Number.isSafeInteger(installments) || installments < 1) {
    throw new RangeError(`installments must be a positive integer (got ${installments})`);
  }
  if (!Number.isSafeInteger(intervalMs) || intervalMs <= 0 || !Number.isSafeInteger(firstAt)) {
    throw new RangeError(`installments need a positive interval and a first moment (got ${intervalMs}, ${firstAt})`);
  }
}

/**
 * How much of `total` a schedule has unlocked by `at`, with the arithmetic
 * the validator checks. For installments that is the Deliver rule: `k` of `n`
 * are unlocked once `at` reaches `firstAt + (k − 1) · intervalMs`, and they
 * bring the total to `floor(total · k / n)`, so the last one absorbs the
 * rounding. It never decreases as `at` grows.
 */
export function unlockedAt(total: bigint, schedule: ReleaseSchedule, at: number): bigint {
  requireSchedule(schedule);
  if (schedule.kind === "linear") return linearVested(total, schedule.start, schedule.end, at);
  requireNonNegative("total", total);
  const { firstAt, intervalMs, installments } = schedule;
  if (at < firstAt) return 0n;
  const unlocked = Math.min(installments, 1 + Math.floor((at - firstAt) / intervalMs));
  return (total * BigInt(unlocked)) / BigInt(installments);
}

/** The last moment a schedule still holds everything back. */
export function scheduleStart(schedule: ReleaseSchedule): number {
  return schedule.kind === "linear" ? schedule.start : schedule.firstAt;
}

/** The moment from which a schedule has unlocked everything. */
export function scheduleEnd(schedule: ReleaseSchedule): number {
  requireSchedule(schedule);
  return schedule.kind === "linear"
    ? schedule.end
    : schedule.firstAt + (schedule.installments - 1) * schedule.intervalMs;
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
