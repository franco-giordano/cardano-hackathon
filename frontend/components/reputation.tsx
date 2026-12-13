import {
  CHECK_GROUPS,
  type Level,
  LEVEL_NAME,
  type CheckKey,
} from "@/lib/reputation";
import { Icon } from "./icon";

/** A shop's level next to its name: a green tick once it is verified. */
export function LevelBadge({ level }: { level: Level }) {
  if (level === "new") {
    return (
      <span className="font-label-md text-label-md text-on-surface-variant">
        Comercio nuevo
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-space-xs font-label-md text-label-md text-success">
      <Icon name="done" className="h-4 w-4" />
      {LEVEL_NAME[level]}
    </span>
  );
}

/**
 * Every check, grouped, with the ones the shop has passed ticked. `pending`
 * renders what goes next to a check that is still missing (the shop's own
 * screen puts a button there); `withDetail` adds what each check means.
 */
export function CheckList({
  passed,
  withDetail = false,
  pending,
}: {
  passed: readonly CheckKey[];
  withDetail?: boolean;
  pending?: (key: CheckKey) => React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-space-md">
      {CHECK_GROUPS.map((group) => (
        <div key={group.name} className="flex flex-col gap-space-xs">
          <h3 className="font-label-lg text-label-lg text-on-surface">{group.name}</h3>
          <ul className="flex flex-col divide-y divide-outline-variant">
            {group.checks.map((check) => {
              const done = passed.includes(check.key);
              return (
                <li key={check.key} className="flex flex-col gap-space-xs py-space-sm">
                  <div className="flex items-center justify-between gap-space-sm">
                    <span className={done ? "" : "text-on-surface-variant"}>
                      {check.title}
                    </span>
                    {done ? (
                      <span className="inline-flex shrink-0 items-center gap-space-xs rounded-full bg-success-container px-3 py-1 font-label-sm text-label-sm text-success">
                        <Icon name="done" className="h-4 w-4" />
                        Listo
                      </span>
                    ) : (
                      <span className="shrink-0 rounded-full bg-surface-container px-3 py-1 font-label-sm text-label-sm text-on-surface-variant">
                        Pendiente
                      </span>
                    )}
                  </div>
                  {withDetail && (
                    <p className="font-body-sm text-body-sm text-on-surface-variant">
                      {check.detail}
                    </p>
                  )}
                  {!done && pending?.(check.key)}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}
