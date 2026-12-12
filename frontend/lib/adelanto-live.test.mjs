import assert from "node:assert/strict";
import { test } from "node:test";

import { leerUnidades, mostrarAda, mostrarCreditos } from "./adelanto-live.ts";
import { mostrarDuracion } from "./formato.ts";

test("convierte aportes con separadores argentinos sin redondear lovelace", () => {
  assert.equal(leerUnidades(" 1.234,500001 "), 1_234_500_001n);
  assert.equal(mostrarAda("1234500001"), "1.234,500001 ADA");
  assert.equal(mostrarCreditos(1_234_500_000n), "1.234,5");
});

test("rechaza aportes negativos, con más de seis decimales o demasiado grandes", () => {
  for (const invalido of ["", "-1", "1,0000001", "1.000.000.000", "2 ADA"]) {
    assert.equal(leerUnidades(invalido), 0n, invalido);
  }
  assert.equal(leerUnidades("999.999.999,999999"), 999_999_999_999_999n);
});

test("presenta de forma exacta plazos de vesting del devnet y de la red", () => {
  assert.equal(mostrarDuracion(45_000), "45 segundos");
  assert.equal(mostrarDuracion(86_400_000), "1 día");
  assert.equal(mostrarDuracion(4_838_400_000), "8 semanas");
});
