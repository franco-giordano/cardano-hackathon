// The switch between the lists of one screen, such as the open campaigns and
// the closed ones: a track of equal pills, with a white thumb that slides
// under the one picked.

export function Tabs<Key extends string>({
  label, options, current, select,
}: {
  /** What the lists are of, for a screen reader. */
  label: string;
  options: { key: Key; name: string; count?: number }[];
  current: Key;
  select: (key: Key) => void;
}) {
  const index = Math.max(0, options.findIndex(({ key }) => key === current));
  return (
    <div
      role="group"
      aria-label={label}
      className="relative grid auto-cols-fr grid-flow-col rounded-full bg-surface-container p-1 lg:w-fit lg:min-w-[22rem]"
    >
      <span
        aria-hidden
        className="absolute inset-y-1 left-1 rounded-full bg-surface-container-lowest shadow-[0_1px_3px_rgb(27_31_51/0.18)] transition-transform duration-300 ease-out-quart"
        style={{ width: `calc((100% - 0.5rem) / ${options.length})`, transform: `translateX(${index * 100}%)` }}
      />
      {options.map(({ key, name, count }) => (
        <button
          key={key}
          type="button"
          aria-pressed={key === current}
          onClick={() => select(key)}
          className={`relative flex min-h-[40px] items-center justify-center gap-space-xs rounded-full px-space-md font-label-md text-label-md transition-colors duration-200 ${
            key === current ? "text-on-surface" : "text-on-surface-variant hover:text-on-surface"
          }`}
        >
          {name}
          {count !== undefined && (
            <span className={`rounded-full px-2 py-0.5 font-label-sm text-label-sm tabular-nums transition-colors duration-200 ${
              key === current ? "bg-on-surface text-inverse-on-surface" : "bg-surface-container-high text-on-surface-variant"
            }`}>
              {count}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}
