"use client";

import { useState } from "react";
import Image from "next/image";

import type { CampaignPhoto } from "@/lib/campaign-media";
import { Icon } from "./icon";

const CONTROL = "absolute top-1/2 z-10 grid size-11 -translate-y-1/2 cursor-pointer place-items-center rounded-full bg-white/95 text-primary shadow hover:bg-primary-fixed";

export function CampaignCover({ photos, shop, sizes, eager, className }: {
  photos: CampaignPhoto[];
  shop: string;
  sizes: string;
  eager?: boolean;
  className: string;
}) {
  const [path, setPath] = useState<string>();
  const index = Math.max(0, photos.findIndex(photo => photo.path === path));
  const photo = photos[index];
  if (!photo) return null;

  const multiple = photos.length > 1;
  function move(direction: number) {
    setPath(photos[(index + direction + photos.length) % photos.length].path);
  }

  return (
    <div role={multiple ? "group" : undefined} aria-label={multiple ? `Fotos de ${shop}` : undefined}
      className={`relative ${className}`}>
      <Image src={photo.url} alt={photo.alt} fill sizes={sizes} loading={eager ? "eager" : undefined}
        className="object-cover" />
      {multiple && (
        <>
          <button type="button" aria-label="Foto anterior" className={`${CONTROL} left-space-sm`} onClick={() => move(-1)}>
            <Icon name="chevron" className="rotate-180" />
          </button>
          <button type="button" aria-label="Foto siguiente" className={`${CONTROL} right-space-sm`} onClick={() => move(1)}>
            <Icon name="chevron" />
          </button>
          <span aria-live="polite"
            className="pointer-events-none absolute bottom-space-sm left-1/2 -translate-x-1/2 rounded-full bg-black/75 px-space-sm py-space-xs text-label-sm text-white">
            <span aria-hidden>{index + 1} / {photos.length}</span>
            <span className="sr-only">Foto {index + 1} de {photos.length}. {photo.alt}</span>
          </span>
        </>
      )}
    </div>
  );
}
