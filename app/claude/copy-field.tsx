"use client";

import { useState } from "react";

/** Un valore con il pulsante Copia; `copy` è quello che finisce negli appunti, se diverso da quello mostrato. */
export function CopyField({ value, copy, label }: { value: string; copy?: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="copy-field">
      {label ? (
        <span className="copy-text">
          <span className="copy-label">{label}</span>
          <code>{value}</code>
        </span>
      ) : (
        <code>{value}</code>
      )}
      <button
        className="btn btn-ghost"
        type="button"
        aria-label={label ? `Copia ${label.toLowerCase()}` : "Copia"}
        onClick={() =>
          navigator.clipboard.writeText(copy ?? value).then(
            () => {
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            },
            () => undefined,
          )
        }
      >
        {copied ? "Copiato" : "Copia"}
      </button>
    </div>
  );
}
