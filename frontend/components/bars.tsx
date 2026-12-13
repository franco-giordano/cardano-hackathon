// The bar that shows how far a raise is, the chip that says how it stands and
// the badge with what it gives on top.

/** A raise's progress, 0 to 100. It fills up to its mark when it appears. */
export function GoalBar({ percent }: { percent: number }) {
  return (
    <div
      role="progressbar"
      aria-valuenow={percent}
      aria-valuemin={0}
      aria-valuemax={100}
      className="h-2 w-full overflow-hidden rounded-full bg-surface-container"
    >
      <div className="h-full animate-grow rounded-full bg-primary" style={{ width: `${Math.min(100, percent)}%` }} />
    </div>
  );
}

const TONE = {
  /** Something a person can still act on: "Abierta". */
  open: "bg-success-container text-success",
  /** How it ended, or why it cannot be bought: "Liquidada", "Cupo completo". */
  closed: "bg-surface-container text-on-surface-variant",
} as const;

/** How a campaign stands, as a small pill. */
export function StatusChip({ tone = "open", children }: { tone?: keyof typeof TONE; children: React.ReactNode }) {
  return (
    <span className={`inline-flex shrink-0 items-center rounded-full px-3 py-1 font-label-sm text-label-sm ${TONE[tone]}`}>
      {children}
    </span>
  );
}

/** The extra a campaign gives, in the one warm colour: "+25 % en créditos". */
export function BonusBadge({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <span className={`inline-flex items-center rounded-full bg-primary px-3 py-1 font-label-md text-label-md text-on-primary tabular-nums ${className}`}>
      {children}
    </span>
  );
}
