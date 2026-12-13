// How numbers are written on screen: Argentine grouping, no crypto units.

const integers = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 0 });
const twoDecimals = new Intl.NumberFormat("es-AR", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** "$1.340.000" */
export function formatPesos(amount: bigint | number): string {
  return `$${integers.format(amount)}`;
}

/** "1.340.000", for an input that already shows the "$". */
export function formatThousands(amount: bigint | number): string {
  return integers.format(amount);
}

/** The whole number typed into an amount field, ignoring dots and spaces. */
export function parseAmount(text: string, max = 100_000_000n): bigint {
  const digits = text.replace(/\D/g, "").slice(0, 12);
  const amount = digits === "" ? 0n : BigInt(digits);
  return amount > max ? max : amount;
}

/** A wallet balance in lovelace as "1.234,56". */
export function formatBalance(lovelace: bigint): string {
  return twoDecimals.format(Number(lovelace) / 1_000_000);
}

/** "25", from a bonus in basis points (2500). */
export function formatPercent(bps: bigint): string {
  return twoDecimals.format(Number(bps) / 100).replace(/,00$/, "");
}

export function formatTimeUntil(deadline: number, now: number): string {
  const minutes = Math.floor((deadline - now) / 60_000);
  if (deadline <= now) return "Cerró";
  if (minutes < 1) return "Cierra en menos de 1 min";
  if (minutes < 60) return `Cierra en ${minutes} min`;
  if (minutes < 1_440) return `Cierra en ${Math.floor(minutes / 60)} h`;
  return `Cierra en ${Math.floor(minutes / 1_440)} d`;
}
