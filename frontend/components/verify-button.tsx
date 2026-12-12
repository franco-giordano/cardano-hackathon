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
        className="self-start font-label-md text-label-md text-primary-container underline underline-offset-4"
      >
        Completar
      </button>
      {notice && (
        <p role="status" className="font-body-sm text-body-sm font-semibold text-primary">
          Todavía no se puede completar desde acá: es una versión de prueba.
        </p>
      )}
    </div>
  );
}
