"use client";

import { useState } from "react";

import { mostrarCreditos, mostrarDia, type CreditosDelDia } from "@/lib/adelanto-live";

// The drawing's own units. The SVG scales as a whole to the width of the
// sheet, which is close to this on every screen, so the text keeps its size.
const ANCHO = 360;
const ALTO = 156;
const MARGEN = { izquierda: 38, derecha: 10, arriba: 18, abajo: 22 };
const BASE = ALTO - MARGEN.abajo;

const UNIDAD = 1_000_000;

/**
 * Round values for the axis, from zero to the first one at or past `maximo`:
 * the finest round step that needs no more than five of them above zero.
 */
function marcas(maximo: number): number[] {
  const potencia = 10 ** Math.floor(Math.log10(maximo));
  const paso = [0.1, 0.2, 0.25, 0.5, 1, 2, 2.5, 5, 10]
    .map((multiplo) => multiplo * potencia)
    .find((candidato) => Math.ceil(maximo / candidato) <= 5)!;
  return Array.from({ length: Math.ceil(maximo / paso) + 1 }, (_, i) => i * paso);
}

/**
 * How many credits a schedule has unlocked by the end of each day, as steps
 * that climb to the total. Pointing at a day, or walking the days with the
 * arrow keys, reads its amount above the drawing. The list of deliveries next
 * to it carries the same numbers as text.
 */
export function GraficoCreditos({ dias, ahora }: { dias: CreditosDelDia[]; ahora: number }) {
  const [elegido, setElegido] = useState<number | null>(null);
  const valores = dias.map((dia) => Number(dia.creditos) / UNIDAD);
  const ejeY = marcas(valores.at(-1)!);
  const tope = ejeY.at(-1)!;
  const paso = (ANCHO - MARGEN.izquierda - MARGEN.derecha) / dias.length;
  const x = (i: number) => MARGEN.izquierda + i * paso;
  const y = (valor: number) => BASE - (valor / tope) * (BASE - MARGEN.arriba);

  const hoy = dias.findIndex((dia) => ahora >= dia.desde && ahora < dia.hasta);
  // With nothing pointed at, the reading is today's, or the total when today
  // falls outside the schedule.
  const indice = elegido ?? (hoy >= 0 ? hoy : dias.length - 1);
  const ultimo = dias.length - 1;

  // Each day is a tread as wide as its slot, at the height of what it ends with.
  const escalera = valores
    .map((valor, i) => `${i === 0 ? `M ${x(0)}` : "V"} ${y(valor)} H ${x(i + 1)}`)
    .join(" ");
  const numero = new Intl.NumberFormat("es-AR", {
    maximumFractionDigits: 2, notation: tope >= 10_000 ? "compact" : "standard",
  });

  function apuntar(evento: React.PointerEvent<SVGSVGElement>) {
    const caja = evento.currentTarget.getBoundingClientRect();
    const posicion = ((evento.clientX - caja.left) / caja.width) * ANCHO;
    setElegido(Math.min(ultimo, Math.max(0, Math.floor((posicion - MARGEN.izquierda) / paso))));
  }

  function recorrer(evento: React.KeyboardEvent) {
    const destino = {
      ArrowLeft: Math.max(0, indice - 1), ArrowRight: Math.min(ultimo, indice + 1), Home: 0, End: ultimo,
    }[evento.key];
    if (destino === undefined) return;
    evento.preventDefault();
    setElegido(destino);
  }

  return (
    <figure className="flex flex-col gap-space-xs">
      <figcaption className="font-label-md text-label-md text-primary-container">
        Créditos habilitados al final de cada día
      </figcaption>
      <p aria-live="polite" className="flex items-baseline justify-between gap-space-sm font-body-sm text-body-sm">
        <span className="text-on-surface-variant">
          {indice === hoy ? "Al final de hoy" : `Al final del ${mostrarDia(dias[indice].desde)}`}
        </span>
        <strong className="font-label-lg text-label-lg text-primary">
          {mostrarCreditos(dias[indice].creditos)} créditos
        </strong>
      </p>
      <svg
        viewBox={`0 0 ${ANCHO} ${ALTO}`}
        role="group"
        tabIndex={0}
        aria-label={`Créditos habilitados por día, del ${mostrarDia(dias[0].desde)} al ${mostrarDia(dias[ultimo].desde)}. Las flechas recorren los días.`}
        className="w-full touch-pan-y select-none"
        onPointerMove={apuntar}
        onPointerDown={apuntar}
        onPointerLeave={() => setElegido(null)}
        onKeyDown={recorrer}
        onBlur={() => setElegido(null)}
      >
        {ejeY.map((marca) => (
          <g key={marca}>
            <line x1={MARGEN.izquierda} x2={ANCHO - MARGEN.derecha} y1={y(marca)} y2={y(marca)}
              className="stroke-outline-variant" strokeWidth={1} />
            <text x={MARGEN.izquierda - 6} y={y(marca)} dy="0.32em" textAnchor="end"
              className="fill-on-surface-variant text-[11px] tabular-nums">
              {numero.format(marca)}
            </text>
          </g>
        ))}

        <path d={`${escalera} V ${BASE} H ${x(0)} Z`} className="fill-primary-container/10" />
        <path d={escalera} fill="none" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round"
          className="stroke-primary-container" />

        {hoy >= 0 && (
          <g>
            <line x1={x(hoy + 0.5)} x2={x(hoy + 0.5)} y1={MARGEN.arriba - 4} y2={BASE}
              strokeWidth={1.5} strokeDasharray="6 4" className="stroke-on-surface-variant" />
            <text x={Math.min(ANCHO - MARGEN.derecha - 12, Math.max(MARGEN.izquierda + 12, x(hoy + 0.5)))}
              y={MARGEN.arriba - 8} textAnchor="middle" className="fill-on-surface-variant text-[11px]">
              Hoy
            </text>
          </g>
        )}

        {indice !== hoy && (
          <line x1={x(indice + 0.5)} x2={x(indice + 0.5)} y1={MARGEN.arriba} y2={BASE}
            strokeWidth={1} className="stroke-outline" />
        )}
        <circle cx={x(indice + 0.5)} cy={y(valores[indice])} r={4} strokeWidth={2}
          className="fill-primary-container stroke-surface-container-lowest" />

        <text x={x(0)} y={ALTO - 6} className="fill-on-surface-variant text-[11px] tabular-nums">
          {mostrarDia(dias[0].desde, true)}
        </text>
        <text x={x(dias.length)} y={ALTO - 6} textAnchor="end" className="fill-on-surface-variant text-[11px] tabular-nums">
          {mostrarDia(dias[ultimo].desde, true)}
        </text>
      </svg>
    </figure>
  );
}
