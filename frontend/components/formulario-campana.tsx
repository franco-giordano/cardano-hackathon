"use client";

import { useState } from "react";
import { creditsFor, protocolFee, vestingTotal } from "cardano-hackathon-off-chain/math";

import { COMISION_BPS } from "@/lib/campanas";
import { leerMonto, miles, pesos, porcentaje } from "@/lib/formato";
import { BotonAccion } from "./accion";

const DIAS = [15, 30, 45];
const MESES = [6, 12];
const EXTRAS = [10, 20, 25, 30];
const EJEMPLO = 10_000n;

const campo =
  "min-h-[48px] w-full border border-primary-container bg-surface px-space-md py-space-sm text-on-surface placeholder:text-outline";
const rotulo = "font-label-lg text-label-lg text-on-surface";

/** A row of mutually exclusive choices, as square toggle buttons. */
function Opciones<T extends number>({
  nombre,
  opciones,
  elegida,
  elegir,
  mostrar,
}: {
  nombre: string;
  opciones: T[];
  elegida: T;
  elegir: (opcion: T) => void;
  mostrar: (opcion: T) => string;
}) {
  return (
    <fieldset className="flex flex-col gap-space-sm">
      <legend className={`${rotulo} mb-space-sm`}>{nombre}</legend>
      <div
        className="grid gap-space-sm"
        style={{ gridTemplateColumns: `repeat(${opciones.length}, minmax(0, 1fr))` }}
      >
        {opciones.map((opcion) => (
          <button
            key={opcion}
            type="button"
            aria-pressed={opcion === elegida}
            onClick={() => elegir(opcion)}
            className={`min-h-[48px] border-2 border-primary-container font-label-md text-label-md tabular-nums transition-colors ${
              opcion === elegida
                ? "bg-primary-container text-on-primary"
                : "bg-surface text-primary-container hover:bg-primary-container hover:text-on-primary"
            }`}
          >
            {mostrar(opcion)}
          </button>
        ))}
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

/** Set up a campaign in three steps, with what it means for both sides. */
export function FormularioCampana() {
  const [comercio, setComercio] = useState("");
  const [barrio, setBarrio] = useState("");
  const [proposito, setProposito] = useState("");
  const [meta, setMeta] = useState(2_000_000n);
  const [dias, setDias] = useState(30);
  const [meses, setMeses] = useState(12);
  const [extra, setExtra] = useState(25);

  const tasa = { num: BigInt(100 + extra), den: 100n };
  const comision = protocolFee(meta, COMISION_BPS);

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
        <div className="flex flex-col gap-space-sm">
          <Opciones
            nombre="En cuánto tiempo la recibís"
            opciones={MESES}
            elegida={meses}
            elegir={setMeses}
            mostrar={(m) => `${m} meses`}
          />
          <p className="font-body-sm text-body-sm text-on-surface-variant">
            Se te libera de a poco. Así tus clientes quedan protegidos.
          </p>
        </div>
      </Paso>

      <Paso numero={3} titulo="Qué extra das">
        <Opciones
          nombre="Extra para quien compra"
          opciones={EXTRAS}
          elegida={extra}
          elegir={setExtra}
          mostrar={(e) => `${e} %`}
        />
      </Paso>

      <section
        aria-live="polite"
        className="torn-edge-bottom mb-2 flex flex-col gap-space-sm border-x border-t border-on-secondary-fixed bg-secondary-container p-space-lg text-on-secondary-fixed"
      >
        <span>Quien pone {pesos(EJEMPLO)} recibe</span>
        <span className="font-headline-lg text-headline-lg text-stamp-red tabular-nums">
          {pesos(creditsFor(EJEMPLO, tasa))} en créditos
        </span>
        <div className="flex flex-col gap-space-xs border-t border-on-secondary-fixed pt-space-sm font-body-sm text-body-sm tabular-nums">
          <span>
            Vos recibís {pesos(vestingTotal(meta, COMISION_BPS))} en {meses} meses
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
