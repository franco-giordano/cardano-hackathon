"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const SECTIONS = [
  { href: "/", name: "Explorar", includes: ["/campana"] },
  { href: "/mis-creditos", name: "Mis créditos", includes: ["/canjear"] },
  { href: "/comercio", name: "Mi comercio", includes: [] as string[] },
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
 * The three places a person goes: browse, what they hold, their own shop. It
 * is a cell of the header's grid: a full row of equal tabs on a phone, and from
 * `lg` up a group beside the name, as tall as the bar so the marker of the
 * current section still rests on the bar's bottom edge.
 */
export function Navigation() {
  const path = usePathname();
  return (
    <nav
      aria-label="Secciones"
      className="col-span-2 flex lg:col-span-1 lg:col-start-2 lg:row-start-1 lg:self-stretch"
    >
      {SECTIONS.map((section) => {
        const current = isCurrent(path, section);
        return (
          <Link
            key={section.href}
            href={section.href}
            aria-current={current ? "page" : undefined}
            className={`flex min-h-[44px] flex-1 items-center justify-center border-b-4 font-label-md text-label-md transition-colors lg:flex-none lg:px-space-md lg:pt-1 ${
              current
                ? "border-primary-container text-primary"
                : "border-transparent text-on-surface-variant hover:text-primary"
            }`}
          >
            {section.name}
          </Link>
        );
      })}
    </nav>
  );
}
