import assert from "node:assert/strict";
import { test } from "node:test";

import { alcanza, faltantes, nivelDe, nivelParaExtra } from "./reputacion.ts";

test("la confianza exige identidad completa e historial completo", () => {
  const identidad = ["cuit", "titular", "responsable", "local", "redes"];
  const historial = ["resenas", "antiguedad", "cumplimiento"];
  assert.equal(nivelDe([...identidad.slice(1), ...historial]), "nuevo");
  assert.equal(nivelDe([...identidad, ...historial.slice(1)]), "verificado");
  assert.equal(nivelDe([...identidad, ...historial]), "confianza");
  assert.deepEqual(faltantes("confianza", identidad).map(({ clave }) => clave), historial);
  assert.equal(alcanza("confianza", "verificado"), true);
  assert.equal(alcanza("verificado", "confianza"), false);
});

test("cada bonificación mínima habilita el nivel correspondiente", () => {
  assert.equal(nivelParaExtra(999n), undefined);
  assert.equal(nivelParaExtra(1_000n), "confianza");
  assert.equal(nivelParaExtra(1_499n), "confianza");
  assert.equal(nivelParaExtra(1_500n), "verificado");
  assert.equal(nivelParaExtra(2_499n), "verificado");
  assert.equal(nivelParaExtra(2_500n), "nuevo");
});
