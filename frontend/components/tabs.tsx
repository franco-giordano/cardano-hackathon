// The switch between the lists of one screen, such as the open campaigns and
// the closed ones. It looks like the header's sections, a size down.

export function Tabs<Key extends string>({
  label, options, current, select,
}: {
  /** What the lists are of, for a screen reader. */
  label: string;
  options: { key: Key; name: string; count?: number }[];
  current: Key;
  select: (key: Key) => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex border-b border-primary-container">
      {options.map(({ key, name, count }) => (
        <button
          key={key}
          type="button"
          aria-pressed={key === current}
          onClick={() => select(key)}
          className={`-mb-px flex min-h-[44px] flex-1 items-center justify-center gap-space-xs border-b-4 px-space-md font-label-md text-label-md transition-colors lg:flex-none ${
            key === current
              ? "border-primary-container text-primary"
              : "border-transparent text-on-surface-variant hover:text-primary"
          }`}
        >
          {name}
          {count !== undefined && <span className="tabular-nums">({count})</span>}
        </button>
      ))}
    </div>
  );
}
