"use client";

import Link from "next/link";
import { useState } from "react";
import { creditsFor, merchantPayout, protocolFee } from "cardano-hackathon-off-chain/math";

import { COMISION_BPS, describirEntregas } from "@/lib/campanas";
import { leerMonto, miles, pesos, porcentaje } from "@/lib/formato";
import {
  alcanza,
  EXTRA_MINIMO_BPS,
  faltantes,
  nivelDe,
  nivelParaExtra,
  NIVELES,
  NOMBRE_NIVEL,
  type Verificacion,
} from "@/lib/reputacion";
import { BotonAccion } from "./accion";
import { Icono } from "./icono";

const DIAS = [15, 30, 45];
const EXTRAS = [10, 15, 20, 25, 30];
const CADA_SEMANAS = [1, 2, 4];
const ENTREGAS = [4, 8, 12];
const EJEMPLO = 10_000n;

const campo =
  "min-h-[48px] w-full border border-primary-container bg-surface px-space-md py-space-sm text-on-surface placeholder:text-outline";
const rotulo = "font-label-lg text-label-lg text-on-surface";

/**
 * A row of mutually exclusive choices, as square toggle buttons. The choices
 * `bloqueada` returns true for show a padlock and cannot be picked.
 */
function Opciones<T extends number>({
  nombre,
  opciones,
  elegida,
  elegir,
  mostrar,
  bloqueada,
}: {
  nombre: string;
  opciones: T[];
  elegida: T;
  elegir: (opcion: T) => void;
  mostrar: (opcion: T) => string;
  bloqueada?: (opcion: T) => boolean;
}) {
  return (
    <fieldset className="flex flex-col gap-space-sm">
      <legend className={`${rotulo} mb-space-sm`}>{nombre}</legend>
      <div
        className="grid gap-space-sm"
        style={{ gridTemplateColumns: `repeat(${opciones.length}, minmax(0, 1fr))` }}
      >
        {opciones.map((opcion) => {
          const cerrada = bloqueada?.(opcion) ?? false;
          return (
            <button
              key={opcion}
              type="button"
              disabled={cerrada}
              aria-pressed={opcion === elegida}
              onClick={() => elegir(opcion)}
              className={`flex min-h-[48px] flex-col items-center justify-center border-2 font-label-md text-label-md tabular-nums transition-colors ${
                cerrada
                  ? "border-outline-variant bg-surface-container text-on-surface-variant"
                  : opcion === elegida
                    ? "border-primary-container bg-primary-container text-on-primary"
                    : "border-primary-container bg-surface text-primary-container hover:bg-primary-container hover:text-on-primary"
              }`}
            >
              {cerrada && <Icono nombre="candado" className="h-4 w-4" />}
              {mostrar(opcion)}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

function Paso({
  numero,
  titulo,
  children,
}: {
  numero: number;
  titulo: string;
  children: React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-space-md border border-primary-container bg-surface-container-lowest p-space-md">
      <h2 className="font-headline-md text-headline-md text-primary">
        {numero}. {titulo}
      </h2>
      {children}
    </section>
  );
}

/**
 * Set up a campaign in four steps, with what it means for both sides.
 * `verificaciones` are the checks the shop has passed: they decide how little
 * extra it may give.
 */
export function FormularioCampana({
  verificaciones,
}: {
  verificaciones: readonly Verificacion[];
}) {
  const nivel = nivelDe(verificaciones);
  const minimo = Number(EXTRA_MINIMO_BPS[nivel] / 100n);
  // The next level up, whose lower extra this shop cannot give yet.
  const siguiente = NIVELES.find((n) => !alcanza(nivel, n));

  const [comercio, setComercio] = useState("");
  const [barrio, setBarrio] = useState("");
  const [proposito, setProposito] = useState("");
  const [meta, setMeta] = useState(2_000_000n);
  const [dias, setDias] = useState(30);
  const [extra, setExtra] = useState(Math.max(25, minimo));
  const [cadaSemanas, setCadaSemanas] = useState(1);
  const [cantidad, setCantidad] = useState(8);

  const tasa = { num: BigInt(100 + extra), den: 100n };
  const comision = protocolFee(meta, COMISION_BPS);
  const creditosEjemplo = creditsFor(EJEMPLO, tasa);

  function extraBloqueado(opcion: number): boolean {
    const requerido = nivelParaExtra(BigInt(opcion * 100));
    return requerido === undefined || !alcanza(nivel, requerido);
  }

  function validar(): string | null {
    if (comercio.trim() === "") return "Escribí el nombre de tu comercio.";
    if (barrio.trim() === "") return "Escribí en qué barrio está.";
    if (proposito.trim() === "") return "Contá para qué vas a usar la plata.";
    if (meta <= 0n) return "Escribí cuánta plata necesitás.";
    return null;
  }

  return (
    <>
      <Paso numero={1} titulo="Para qué es">
        <label className="flex flex-col gap-space-sm">
          <span className={rotulo}>Nombre del comercio</span>
          <input
            className={campo}
            value={comercio}
            onChange={(e) => setComercio(e.target.value)}
            placeholder="Café Lo de Marta"
            autoComplete="organization"
          />
        </label>
        <label className="flex flex-col gap-space-sm">
          <span className={rotulo}>Barrio</span>
          <input
            className={campo}
            value={barrio}
            onChange={(e) => setBarrio(e.target.value)}
            placeholder="Palermo"
          />
        </label>
        <label className="flex flex-col gap-space-sm">
          <span className={rotulo}>Para qué vas a usar la plata</span>
          <textarea
            className={campo}
            rows={2}
            value={proposito}
            onChange={(e) => setProposito(e.target.value)}
            placeholder="Para comprar una máquina de espresso nueva"
          />
        </label>
      </Paso>

      <Paso numero={2} titulo="Cuánto necesitás">
        <label className="flex flex-col gap-space-sm">
          <span className={rotulo}>Meta</span>
          <span className="relative flex items-center">
            <span className="pointer-events-none absolute left-space-md font-headline-md text-headline-md text-primary">
              $
            </span>
            <input
              inputMode="numeric"
              autoComplete="off"
              value={miles(meta)}
              onChange={(e) => setMeta(leerMonto(e.target.value, 1_000_000_000n))}
              className="min-h-[56px] w-full border border-primary-container bg-surface pr-space-md pl-9 font-headline-lg text-headline-lg text-primary tabular-nums"
            />
          </span>
        </label>
        <Opciones
          nombre="Días para juntarla"
          opciones={DIAS}
          elegida={dias}
          elegir={setDias}
          mostrar={(d) => `${d}`}
        />
        <p className="font-body-sm text-body-sm text-on-surface-variant">
          Si llegás a la meta, recibís toda la plata junta ese mismo día.
        </p>
      </Paso>

      <Paso numero={3} titulo="Qué extra das">
        <Opciones
          nombre="Extra para quien compra"
          opciones={EXTRAS}
          elegida={extra}
          elegir={setExtra}
          mostrar={(e) => `${e} %`}
          bloqueada={extraBloqueado}
        />
        <p className="font-body-sm text-body-sm text-on-surface-variant tabular-nums">
          Tu nivel es {NOMBRE_NIVEL[nivel]}: tenés que dar al menos {minimo} %.
        </p>
        {siguiente && (
          <>
            <p className="font-body-sm text-body-sm text-on-surface-variant tabular-nums">
              Con el nivel {NOMBRE_NIVEL[siguiente]} podés dar desde{" "}
              {porcentaje(EXTRA_MINIMO_BPS[siguiente])} %. Te falta:{" "}
              {faltantes(siguiente, verificaciones)
                .map((chequeo) => chequeo.titulo)
                .join(", ")}
              .
            </p>
            <Link
              href="/comercio/verificacion"
              className="self-start font-label-lg text-label-lg text-primary-container underline underline-offset-4"
            >
              Completá tus verificaciones para dar menos extra
            </Link>
          </>
        )}
      </Paso>

      <Paso numero={4} titulo="Cómo lo reciben">
        <Opciones
          nombre="En cuántas entregas"
          opciones={ENTREGAS}
          elegida={cantidad}
          elegir={setCantidad}
          mostrar={(n) => `${n}`}
        />
        <Opciones
          nombre="Cada cuánto"
          opciones={CADA_SEMANAS}
          elegida={cadaSemanas}
          elegir={setCadaSemanas}
          mostrar={(s) => (s === 1 ? "1 semana" : `${s} semanas`)}
        />
        <p className="font-body-sm text-body-sm text-on-surface-variant">
          Los créditos les llegan a tus clientes de a poco. Así vuelven seguido y
          no te los canjean todos juntos.
        </p>
      </Paso>

      <section
        aria-live="polite"
        className="torn-edge-bottom mb-2 flex flex-col gap-space-sm border-x border-t border-on-secondary-fixed bg-secondary-container p-space-lg text-on-secondary-fixed"
      >
        <span>Quien pone {pesos(EJEMPLO)} recibe</span>
        <span className="font-headline-lg text-headline-lg text-stamp-red tabular-nums">
          {pesos(creditosEjemplo)} en créditos
        </span>
        <span className="font-body-sm text-body-sm tabular-nums">
          en {describirEntregas({ cantidad, cadaSemanas })}: unos{" "}
          {pesos(creditosEjemplo / BigInt(cantidad))} cada vez
        </span>
        <div className="flex flex-col gap-space-xs border-t border-on-secondary-fixed pt-space-sm font-body-sm text-body-sm tabular-nums">
          <span>
            Vos recibís {pesos(merchantPayout(meta, COMISION_BPS))} al llegar a la meta
          </span>
          <span>
            Adelanto cobra {porcentaje(COMISION_BPS)} % si llegás a la meta: {pesos(comision)}
          </span>
          <span>Tenés {dias} días para juntarla</span>
        </div>
      </section>

      <div className="flex flex-col gap-space-sm">
        <BotonAccion verbo="publicar la campaña" validar={validar}>
          Publicar campaña
        </BotonAccion>
        <p className="text-center font-body-sm text-body-sm text-on-surface-variant">
          Si no llegás a la meta, cada cliente recupera lo que puso y no pagás nada.
        </p>
      </div>
    </>
  );
}
