"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { Icon, type IconName } from "./icon";

const SECTIONS: { href: string; name: string; icon: IconName; includes: string[] }[] = [
  { href: "/", name: "Explorar", icon: "explore", includes: ["/campana"] },
  { href: "/mis-creditos", name: "Mis créditos", icon: "credits", includes: ["/canjear"] },
  { href: "/comercio", name: "Mi comercio", icon: "shop", includes: [] },
];

function isCurrent(path: string, section: (typeof SECTIONS)[number]): boolean {
  if (section.href === "/") {
    return path === "/" || section.includes.some((p) => path.startsWith(p));
  }
  return (
    path.startsWith(section.href) || section.includes.some((p) => path.startsWith(p))
  );
}

/**
 * The three places a person goes: browse, what they hold, their own shop.
 * `tabs` is the bar fixed to the bottom of a phone, an icon over each name;
 * `bar` is the row of pills inside the header from `lg` up. A screen renders
 * both and shows one.
 */
export function Navigation({ as }: { as: "tabs" | "bar" }) {
  const path = usePathname();
  if (as === "bar") {
    return (
      <nav aria-label="Secciones" className="hidden items-center gap-space-xs lg:flex">
        {SECTIONS.map((section) => {
          const current = isCurrent(path, section);
          return (
            <Link
              key={section.href}
              href={section.href}
              aria-current={current ? "page" : undefined}
              className={`flex min-h-[40px] items-center rounded-full px-space-md font-label-md text-label-md transition-colors duration-200 active:scale-[0.97] ${
                current
                  ? "bg-primary-container text-on-primary-container"
                  : "text-on-surface-variant hover:bg-surface-container hover:text-on-surface"
              }`}
            >
              {section.name}
            </Link>
          );
        })}
      </nav>
    );
  }
  return (
    <nav
      aria-label="Secciones"
      style={{ viewTransitionName: "site-tabs" }}
      className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-3 border-t border-outline-variant bg-surface-container-lowest pb-[env(safe-area-inset-bottom)] shadow-float lg:hidden"
    >
      {SECTIONS.map((section) => {
        const current = isCurrent(path, section);
        return (
          <Link
            key={section.href}
            href={section.href}
            aria-current={current ? "page" : undefined}
            className={`group relative flex min-h-[60px] flex-col items-center justify-center gap-0.5 font-label-sm text-label-sm transition-colors duration-200 ${
              current ? "text-primary" : "text-on-surface-variant hover:text-on-surface"
            }`}
          >
            {/* The mark of the current section, on the bar's top edge. */}
            <span
              aria-hidden
              className={`absolute top-0 h-[3px] w-10 rounded-b-full bg-primary transition-transform duration-300 ease-out-quart ${
                current ? "scale-x-100" : "scale-x-0"
              }`}
            />
            <Icon name={section.icon} className="transition-transform duration-200 ease-out-quart group-active:scale-90" />
            {section.name}
          </Link>
        );
      })}
    </nav>
  );
}
