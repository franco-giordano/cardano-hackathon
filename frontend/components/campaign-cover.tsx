"use client";

import { useState } from "react";
import Image from "next/image";

import type { CampaignPhoto } from "@/lib/campaign-media";
import { Icon } from "./icon";

// The arrows are always there for a finger; with a mouse they wait until the
// pointer is over the photo, or the keyboard reaches them.
const CONTROL =
  "absolute top-1/2 z-10 grid size-10 -translate-y-1/2 place-items-center rounded-full bg-white/95 text-on-surface shadow-float transition-[opacity,transform,background-color] duration-200 ease-out-quart hover:scale-110 hover:bg-white active:scale-95 focus-visible:opacity-100 group-hover/cover:opacity-100 [@media(hover:hover)]:opacity-0";

/**
 * A campaign's photos, one at a time. Moving to another one fades it in over
 * the one that was showing. With no photos it is a quiet placeholder, so the
 * card keeps its shape.
 */
export function CampaignCover({ photos, shop, sizes, eager, className }: {
  photos: CampaignPhoto[];
  shop: string;
  sizes: string;
  eager?: boolean;
  className: string;
}) {
  const [shown, setShown] = useState<{ path?: string; previous?: string }>({});
  const index = Math.max(0, photos.findIndex(photo => photo.path === shown.path));
  const photo = photos[index];
  if (!photo) {
    return (
      <div className={`grid place-items-center bg-surface-container text-outline ${className}`}>
        <Icon name="shop" className="size-10" />
      </div>
    );
  }

  const previous = photos.find(candidate => candidate.path === shown.previous);
  const multiple = photos.length > 1;
  function move(direction: number) {
    setShown({ path: photos[(index + direction + photos.length) % photos.length].path, previous: photo.path });
  }

  return (
    <div role={multiple ? "group" : undefined} aria-label={multiple ? `Fotos de ${shop}` : undefined}
      className={`group/cover relative overflow-hidden bg-surface-container ${className}`}>
      {/* On a card (a `group`), the photo comes a little closer under the pointer. */}
      <div className="absolute inset-0 transition-transform duration-700 ease-out-quart group-hover:scale-[1.04]">
        {previous && previous.path !== photo.path && (
          <Image key={previous.path} src={previous.url} alt="" fill sizes={sizes} className="object-cover" />
        )}
        <Image key={photo.path} src={photo.url} alt={photo.alt} fill sizes={sizes} loading={eager ? "eager" : undefined}
          className={`object-cover ${shown.previous ? "animate-fade-in" : ""}`} />
      </div>
      {multiple && (
        <>
          <button type="button" aria-label="Foto anterior" className={`${CONTROL} left-space-sm`} onClick={() => move(-1)}>
            <Icon name="chevron" className="size-5 rotate-180" />
          </button>
          <button type="button" aria-label="Foto siguiente" className={`${CONTROL} right-space-sm`} onClick={() => move(1)}>
            <Icon name="chevron" className="size-5" />
          </button>
          <span aria-live="polite"
            className="pointer-events-none absolute right-space-sm bottom-space-sm rounded-full bg-on-surface/75 px-space-sm py-space-xs font-label-sm text-label-sm text-white tabular-nums">
            <span aria-hidden>{index + 1} / {photos.length}</span>
            <span className="sr-only">Foto {index + 1} de {photos.length}. {photo.alt}</span>
          </span>
        </>
      )}
    </div>
  );
}
