"use client";

import { useEffect, useRef, useState } from "react";

import { mostrarCreditos, mostrarDia, type CreditosDelDia } from "@/lib/adelanto-live";

const MARGEN = { izquierda: 38, derecha: 10, arriba: 18, abajo: 22 };
const UNIDAD = 1_000_000;
// The amounts are a summary: two places, cut like the rest of "Tu aporte".
const DECIMALES = 2;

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

/** The days that get a date under the axis: the first, the last, and as many between as fit. */
function diasRotulados(cantidad: number, paso: number): number[] {
  const ultimo = cantidad - 1;
  const salto = Math.max(1, Math.ceil(72 / paso));
  const dias = [];
  for (let i = 0; (ultimo - i) * paso >= 56; i += salto) dias.push(i);
  return [...dias, ultimo];
}

/**
 * How many credits a schedule has unlocked by the end of each day, as steps
 * that climb to the total. It is by day whatever the campaign: the question
 * it answers is what you will have when a day is over. Pointing at a day, or
 * walking the days with the arrow keys, reads its amount above the drawing.
 * The list of deliveries next to it carries the same numbers as text.
 *
 * It is drawn at the width of whatever holds it, in real pixels, so the text
 * keeps its size on a phone and on a wide column alike.
 */
export function GraficoCreditos({ dias, ahora }: { dias: CreditosDelDia[]; ahora: number }) {
  const caja = useRef<HTMLDivElement>(null);
  const [ancho, setAncho] = useState(360);
  const [elegido, setElegido] = useState<number | null>(null);
  useEffect(() => {
    const observador = new ResizeObserver(([entrada]) => setAncho(Math.round(entrada.contentRect.width)));
    observador.observe(caja.current!);
    return () => observador.disconnect();
  }, []);

  const alto = Math.min(240, Math.max(156, Math.round(ancho * 0.36)));
  const base = alto - MARGEN.abajo;
  const valores = dias.map((dia) => Number(dia.creditos) / UNIDAD);
  const ejeY = marcas(valores.at(-1)!);
  const tope = ejeY.at(-1)!;
  const paso = (ancho - MARGEN.izquierda - MARGEN.derecha) / dias.length;
  const x = (i: number) => MARGEN.izquierda + i * paso;
  const y = (valor: number) => base - (valor / tope) * (base - MARGEN.arriba);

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
    const posicion = evento.clientX - evento.currentTarget.getBoundingClientRect().left;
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
          {mostrarCreditos(dias[indice].creditos, DECIMALES)} créditos
        </strong>
      </p>
      <div ref={caja}>
        <svg
          width={ancho}
          height={alto}
          role="group"
          tabIndex={0}
          aria-label={`Créditos habilitados al final de cada día, del ${mostrarDia(dias[0].desde)} al ${mostrarDia(dias[ultimo].desde)}. Las flechas izquierda y derecha recorren los días.`}
          className="block max-w-full touch-pan-y select-none"
          onPointerMove={apuntar}
          onPointerDown={apuntar}
          onPointerLeave={() => setElegido(null)}
          onKeyDown={recorrer}
          onBlur={() => setElegido(null)}
        >
          {ejeY.map((marca) => (
            <g key={marca}>
              <line x1={MARGEN.izquierda} x2={ancho - MARGEN.derecha} y1={y(marca)} y2={y(marca)}
                className="stroke-outline-variant" strokeWidth={1} />
              <text x={MARGEN.izquierda - 6} y={y(marca)} dy="0.32em" textAnchor="end"
                className="fill-on-surface-variant text-[11px] tabular-nums">
                {numero.format(marca)}
              </text>
            </g>
          ))}

          <path d={`${escalera} V ${base} H ${x(0)} Z`} className="fill-primary-container/10" />
          <path d={escalera} fill="none" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round"
            className="stroke-primary-container" />

          {hoy >= 0 && (
            <g>
              <line x1={x(hoy + 0.5)} x2={x(hoy + 0.5)} y1={MARGEN.arriba - 4} y2={base}
                strokeWidth={1.5} strokeDasharray="6 4" className="stroke-on-surface-variant" />
              <text x={Math.min(ancho - MARGEN.derecha - 12, Math.max(MARGEN.izquierda + 12, x(hoy + 0.5)))}
                y={MARGEN.arriba - 8} textAnchor="middle" className="fill-on-surface-variant text-[11px]">
                Hoy
              </text>
            </g>
          )}

          {indice !== hoy && (
            <line x1={x(indice + 0.5)} x2={x(indice + 0.5)} y1={MARGEN.arriba} y2={base}
              strokeWidth={1} className="stroke-outline" />
          )}
          <circle cx={x(indice + 0.5)} cy={y(valores[indice])} r={4} strokeWidth={2}
            className="fill-primary-container stroke-surface-container-lowest" />

          {diasRotulados(dias.length, paso).map((i) => (
            <text key={i} y={alto - 6} className="fill-on-surface-variant text-[11px] tabular-nums"
              x={i === 0 ? x(0) : i === ultimo ? x(dias.length) : x(i + 0.5)}
              textAnchor={i === 0 ? "start" : i === ultimo ? "end" : "middle"}>
              {mostrarDia(dias[i].desde, true)}
            </text>
          ))}
        </svg>
      </div>
    </figure>
  );
}
