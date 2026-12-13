"use client";

import { useState } from "react";

/**
 * Starts one of the shop's checks. The checks are not wired yet, so for now it
 * only says so.
 */
export function VerifyButton({ title }: { title: string }) {
  const [notice, setNotice] = useState(false);
  return (
    <div className="flex flex-col gap-space-xs">
      <button
        type="button"
        onClick={() => setNotice(true)}
        aria-label={`Completar: ${title}`}
        className="self-start font-label-md text-label-md text-on-surface underline decoration-outline underline-offset-4 transition-colors duration-200 hover:text-primary hover:decoration-primary"
      >
        Completar
      </button>
      {notice && (
        <p role="status" className="animate-fade-in font-body-sm text-body-sm font-semibold text-on-surface">
          Todavía no se puede completar desde acá: es una versión de prueba.
        </p>
      )}
    </div>
  );
}
