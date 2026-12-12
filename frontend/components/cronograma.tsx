import { mostrarCreditos, mostrarFecha, type EntregaCombinada } from "@/lib/adelanto-live";

const ESTADO: Record<EntregaCombinada["estado"], string | null> = {
  entregada: "Recibida",
  parcial: "Recibida en parte",
  disponible: "Lista para recibir",
  pendiente: null,
};

/**
 * What to say next to a schedule while the campaign is not settled: its dates
 * count from the close and move if the campaign settles later.
 */
export const FECHAS_ESTIMADAS =
  "Fechas estimadas: cuentan desde el cierre de la campaña y quedan fijas cuando se liquida.";

/**
 * The deliveries of a contribution, one per row: when each arrives and how
 * many credits it brings. It takes the colour of the sheet it sits on.
 * `decimales` cuts the amounts for a summary; `className` lays the rows out,
 * in columns for instance.
 */
export function Cronograma({
  entregas, conSegundos, decimales, className = "",
}: {
  entregas: { fecha: number; creditos: string | bigint; estado?: EntregaCombinada["estado"] }[];
  conSegundos: boolean;
  decimales?: number;
  className?: string;
}) {
  return (
    <ol className={`font-body-sm text-body-sm ${className}`}>
      {entregas.map((entrega, i) => {
        const estado = entrega.estado && ESTADO[entrega.estado];
        return (
          <li key={entrega.fecha} className="flex break-inside-avoid items-baseline justify-between gap-space-sm border-t border-dashed border-current/30 py-space-xs tabular-nums">
            {/* On a narrow sheet the state drops under the date in one piece. */}
            <span className="flex flex-wrap items-baseline gap-x-space-sm">
              <span className="whitespace-nowrap">{i + 1}. {mostrarFecha(entrega.fecha, conSegundos)}</span>
              {estado && <strong className="whitespace-nowrap font-label-md text-label-md">{estado}</strong>}
            </span>
            <span className="shrink-0">{mostrarCreditos(entrega.creditos, decimales)} créditos</span>
          </li>
        );
      })}
    </ol>
  );
}
