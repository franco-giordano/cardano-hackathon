// The two bars of the product: how far a raise is, and how much of the money
// has been released to the shop versus still protected for the buyers.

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

/**
 * Released to the shop (ink blue) against still protected (stamp green).
 * `liberado` is a share from 0 to 100.
 */
export function BarraLiberacion({ liberado }: { liberado: number }) {
  return (
    <div className="flex flex-col gap-space-sm">
      <div className="flex h-3 w-full border border-on-surface">
        <div className="h-full bg-primary-container" style={{ width: `${liberado}%` }} />
        <div className="h-full bg-stamp-green" style={{ width: `${100 - liberado}%` }} />
      </div>
      <div className="flex items-center justify-between font-label-sm text-label-sm text-on-surface">
        <span className="flex items-center gap-space-xs">
          <span className="inline-block h-3 w-3 bg-primary-container" />
          Liberado al comercio
        </span>
        <span className="flex items-center gap-space-xs">
          <span className="inline-block h-3 w-3 bg-stamp-green" />
          Todavía protegido
        </span>
      </div>
    </div>
  );
}

/** A green rubber-stamp mark: "Meta cumplida", "Congelada". */
export function Sello({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center border-2 border-stamp-green px-space-sm py-space-xs font-label-md text-label-md text-stamp-green">
      {children}
    </span>
  );
}
