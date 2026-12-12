// The switch between the lists of one screen, such as the open campaigns and
// the closed ones. It looks like the header's sections, a size down.

export function Pestanas<Clave extends string>({
  etiqueta, opciones, actual, elegir,
}: {
  /** What the lists are of, for a screen reader. */
  etiqueta: string;
  opciones: { clave: Clave; nombre: string; cantidad?: number }[];
  actual: Clave;
  elegir: (clave: Clave) => void;
}) {
  return (
    <div role="group" aria-label={etiqueta} className="flex border-b border-primary-container">
      {opciones.map(({ clave, nombre, cantidad }) => (
        <button
          key={clave}
          type="button"
          aria-pressed={clave === actual}
          onClick={() => elegir(clave)}
          className={`-mb-px flex min-h-[44px] flex-1 items-center justify-center gap-space-xs border-b-4 px-space-md font-label-md text-label-md transition-colors lg:flex-none ${
            clave === actual
              ? "border-primary-container text-primary"
              : "border-transparent text-on-surface-variant hover:text-primary"
          }`}
        >
          {nombre}
          {cantidad !== undefined && <span className="tabular-nums">({cantidad})</span>}
        </button>
      ))}
    </div>
  );
}
