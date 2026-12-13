import Link from "next/link";
import { Suspense, ViewTransition } from "react";

import { WalletButton } from "./wallet-button";
import { Icon } from "./icon";
import { Navigation } from "./navigation";

/** The label that names the shop whose screen this is. */
export function Tag({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex min-h-[40px] items-center rounded-full bg-surface-container px-space-md font-label-md text-label-md text-on-surface">
      {children}
    </span>
  );
}

/**
 * How wide a screen's content runs. On a phone both are the same column; from
 * `lg` up the wide one opens for screens that lay cards out in a grid, and the
 * narrow one stays put because a form reads worse stretched.
 */
const WIDTH = {
  narrow: "max-w-md",
  wide: "max-w-md lg:max-w-5xl xl:max-w-6xl 2xl:max-w-7xl",
} as const;

/**
 * The bar on top of every screen: the name, and on the right the wallet
 * button unless the screen passes something else (see `Tag`). The sections
 * sit between the two from `lg` up; on a phone they are the tab bar fixed to
 * the bottom edge, where a thumb reaches them.
 */
export function Header({ right }: { right?: React.ReactNode }) {
  return (
    <>
      <header
        style={{ viewTransitionName: "site-header" }}
        className="sticky top-0 z-20 w-full border-b border-outline-variant bg-surface-container-lowest"
      >
        <div
          className={`mx-auto flex min-h-[60px] w-full items-center justify-between gap-space-md px-margin lg:min-h-[68px] ${WIDTH.wide}`}
        >
          <Link
            href="/"
            className="group flex items-center gap-space-sm font-headline-sm text-headline-sm text-on-surface"
          >
            <span className="grid size-9 place-items-center rounded-[0.7rem] bg-primary text-on-primary transition-transform duration-300 ease-out-quart group-hover:-rotate-6 group-active:scale-90">
              <Icon name="shop" className="size-5" />
            </span>
            <span>Adelanto</span>
          </Link>
          <Suspense>
            <Navigation as="bar" />
          </Suspense>
          <div className="flex">{right ?? <WalletButton />}</div>
        </div>
      </header>
      <Suspense>
        <Navigation as="tabs" />
      </Suspense>
    </>
  );
}

/**
 * The column every screen's content sits in: narrow unless the screen asks for
 * the wide one. Going to another screen, the column is what moves: see the
 * view transitions in `globals.css`. On a phone it ends above the tab bar.
 */
export function Page({
  width = "narrow",
  children,
}: {
  width?: keyof typeof WIDTH;
  children: React.ReactNode;
}) {
  return (
    <ViewTransition
      enter={{ "nav-forward": "nav-forward", "nav-back": "nav-back", default: "page-in" }}
      exit={{ "nav-forward": "nav-forward", "nav-back": "nav-back", default: "page-out" }}
      default="none"
    >
      <main
        className={`mx-auto flex w-full flex-1 flex-col gap-space-lg px-margin pt-space-lg pb-[calc(6rem+env(safe-area-inset-bottom))] lg:pb-space-xl ${WIDTH[width]}`}
      >
        {children}
      </main>
    </ViewTransition>
  );
}
