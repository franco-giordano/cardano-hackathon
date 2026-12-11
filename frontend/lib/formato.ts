// How numbers are written on screen: Argentine grouping, no crypto units.

const enteros = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 0 });
const dosDecimales = new Intl.NumberFormat("es-AR", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** "$1.340.000" */
export function pesos(monto: bigint | number): string {
  return `$${enteros.format(monto)}`;
}

/** "1.340.000", for an input that already shows the "$". */
export function miles(monto: bigint | number): string {
  return enteros.format(monto);
}

/** The whole number typed into an amount field, ignoring dots and spaces. */
export function leerMonto(texto: string, maximo = 100_000_000n): bigint {
  const digitos = texto.replace(/\D/g, "").slice(0, 12);
  const monto = digitos === "" ? 0n : BigInt(digitos);
  return monto > maximo ? maximo : monto;
}

/** A wallet balance in lovelace as "1.234,56". */
export function ada(lovelace: bigint): string {
  return dosDecimales.format(Number(lovelace) / 1_000_000);
}

/** "25", from a bonus in basis points (2500). */
export function porcentaje(bps: bigint): string {
  return dosDecimales.format(Number(bps) / 100).replace(/,00$/, "");
}
