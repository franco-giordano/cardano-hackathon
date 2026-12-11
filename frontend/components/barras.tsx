// The bar that shows how far a raise is, and the stamp that marks its outcome.

/** A raise's progress, 0 to 100. */
export function BarraMeta({ porcentaje }: { porcentaje: number }) {
  return (
    <div
      role="progressbar"
      aria-valuenow={porcentaje}
      aria-valuemin={0}
      aria-valuemax={100}
      className="h-3 w-full overflow-hidden border border-primary-container bg-surface-container"
    >
      <div className="h-full bg-primary-container" style={{ width: `${porcentaje}%` }} />
    </div>
  );
}

/** A green rubber-stamp mark: "Meta cumplida", "Abierta". */
export function Sello({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center border-2 border-stamp-green px-space-sm py-space-xs font-label-md text-label-md text-stamp-green">
      {children}
    </span>
  );
}
