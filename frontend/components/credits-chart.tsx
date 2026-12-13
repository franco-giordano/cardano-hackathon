"use client";

import { useEffect, useRef, useState } from "react";

import { formatCredits, formatDay, type DailyCredits } from "@/lib/adelanto-live";

const MARGIN = { left: 38, right: 10, top: 18, bottom: 22 };
const UNIT = 1_000_000;
// The amounts are a summary: two places, cut like the rest of "Tu aporte".
const DECIMALS = 2;

/**
 * Round values for the axis, from zero to the first one at or past `max`:
 * the finest round step that needs no more than five of them above zero.
 */
function ticks(max: number): number[] {
  const power = 10 ** Math.floor(Math.log10(max));
  const step = [0.1, 0.2, 0.25, 0.5, 1, 2, 2.5, 5, 10]
    .map((multiple) => multiple * power)
    .find((candidate) => Math.ceil(max / candidate) <= 5)!;
  return Array.from({ length: Math.ceil(max / step) + 1 }, (_, i) => i * step);
}

/** The days that get a date under the axis: the first, the last, and as many between as fit. */
function labeledDays(count: number, step: number): number[] {
  const last = count - 1;
  const skip = Math.max(1, Math.ceil(72 / step));
  const days = [];
  for (let i = 0; (last - i) * step >= 56; i += skip) days.push(i);
  return [...days, last];
}

/**
 * How many credits a schedule has unlocked by the end of each day, as a line
 * that climbs to the total. It is by day whatever the campaign: the question
 * it answers is what you will have when a day is over. Each day is a point,
 * at what it ends with, and the line runs straight from one to the next, the
 * way credits unlock under linear vesting: a little all the time. Pointing
 * at a day, or walking the days with the arrow keys, reads its amount above
 * the drawing.
 *
 * It is drawn at the width of whatever holds it, in real pixels, so the text
 * keeps its size on a phone and on a wide column alike.
 */
export function CreditsChart({ days, now }: { days: DailyCredits[]; now: number }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(360);
  const [selected, setSelected] = useState<number | null>(null);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
    observer.observe(box.current!);
    return () => observer.disconnect();
  }, []);

  const height = Math.min(240, Math.max(156, Math.round(width * 0.36)));
  const base = height - MARGIN.bottom;
  const values = days.map((day) => Number(day.credits) / UNIT);
  const yAxis = ticks(values.at(-1)!);
  const top = yAxis.at(-1)!;
  const last = days.length - 1;
  // The days are spread from edge to edge: the first one, which ends with
  // nothing, on the axis, and the one that ends with everything on the right.
  const step = (width - MARGIN.left - MARGIN.right) / Math.max(1, last);
  const x = (i: number) => MARGIN.left + i * step;
  const y = (value: number) => base - (value / top) * (base - MARGIN.top);

  const today = days.findIndex((day) => now >= day.from && now < day.to);
  // With nothing pointed at, the reading is today's, or the total when today
  // falls outside the schedule.
  const index = selected ?? (today >= 0 ? today : last);

  const line = values.map((value, i) => `${i === 0 ? "M" : "L"} ${x(i)} ${y(value)}`).join(" ");
  const number = new Intl.NumberFormat("es-AR", {
    maximumFractionDigits: 2, notation: top >= 10_000 ? "compact" : "standard",
  });

  function point(event: React.PointerEvent<SVGSVGElement>) {
    const position = event.clientX - event.currentTarget.getBoundingClientRect().left;
    setSelected(Math.min(last, Math.max(0, Math.round((position - MARGIN.left) / step))));
  }

  function walk(event: React.KeyboardEvent) {
    const target = {
      ArrowLeft: Math.max(0, index - 1), ArrowRight: Math.min(last, index + 1), Home: 0, End: last,
    }[event.key];
    if (target === undefined) return;
    event.preventDefault();
    setSelected(target);
  }

  return (
    <figure className="flex flex-col gap-space-xs">
      <figcaption className="font-label-md text-label-md text-on-surface-variant">
        Créditos habilitados al final de cada día
      </figcaption>
      <p aria-live="polite" className="flex items-baseline justify-between gap-space-sm font-body-sm text-body-sm">
        <span className="text-on-surface-variant">
          {index === today ? "Al final de hoy" : `Al final del ${formatDay(days[index].from)}`}
        </span>
        <strong key={index} className="animate-tick font-label-lg text-label-lg text-on-surface tabular-nums">
          {formatCredits(days[index].credits, DECIMALS)} créditos
        </strong>
      </p>
      <div ref={box}>
        <svg
          width={width}
          height={height}
          role="group"
          tabIndex={0}
          aria-label={`Créditos habilitados al final de cada día, del ${formatDay(days[0].from)} al ${formatDay(days[last].from)}. Las flechas izquierda y derecha recorren los días.`}
          className="block max-w-full cursor-crosshair touch-pan-y rounded-field select-none"
          onPointerMove={point}
          onPointerDown={point}
          onPointerLeave={() => setSelected(null)}
          onKeyDown={walk}
          onBlur={() => setSelected(null)}
        >
          {yAxis.map((tick) => (
            <g key={tick}>
              <line x1={MARGIN.left} x2={width - MARGIN.right} y1={y(tick)} y2={y(tick)}
                className="stroke-outline-variant" strokeWidth={1} />
              <text x={MARGIN.left - 6} y={y(tick)} dy="0.32em" textAnchor="end"
                className="fill-on-surface-variant text-[11px] tabular-nums">
                {number.format(tick)}
              </text>
            </g>
          ))}

          <path d={`${line} V ${base} H ${x(0)} Z`} className="animate-fade-in fill-primary/10" />
          {/* Its length counts as 1, so the dash that draws it in needs no measuring. */}
          <path d={line} fill="none" strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round"
            pathLength={1} strokeDasharray={1} className="animate-draw stroke-primary" />

          {today >= 0 && (
            <g>
              <line x1={x(today)} x2={x(today)} y1={MARGIN.top - 4} y2={base}
                strokeWidth={1.5} strokeDasharray="6 4" className="stroke-on-surface-variant" />
              <text x={Math.min(width - MARGIN.right - 12, Math.max(MARGIN.left + 12, x(today)))}
                y={MARGIN.top - 8} textAnchor="middle" className="fill-on-surface-variant text-[11px]">
                Hoy
              </text>
            </g>
          )}

          {index !== today && (
            <line x1={x(index)} x2={x(index)} y1={MARGIN.top} y2={base}
              strokeWidth={1} className="stroke-outline" />
          )}
          <circle cx={x(index)} cy={y(values[index])} r={5} strokeWidth={2.5}
            className="fill-primary stroke-surface-container-lowest" />

          {labeledDays(days.length, step).map((i) => (
            <text key={i} y={height - 6} className="fill-on-surface-variant text-[11px] tabular-nums"
              x={x(i)}
              textAnchor={i === 0 ? "start" : i === last ? "end" : "middle"}>
              {formatDay(days[i].from, true)}
            </text>
          ))}
        </svg>
      </div>
    </figure>
  );
}
