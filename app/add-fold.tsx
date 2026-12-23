import type { ReactNode } from "react";

/**
 * Un modulo "aggiungi" chiuso in una riga che si apre al tocco: la pagina mostra prima quello che hai.
 * Si apre da solo quando la lista è vuota o stai modificando una voce (`open`).
 */
export function AddFold({ title, open, children, id = "modulo" }: { title: string; open: boolean; children: ReactNode; id?: string }) {
  return (
    <details className="card add-fold" id={id} open={open}>
      <summary>
        <span className="add-plus" aria-hidden />
        <span className="form-title">{title}</span>
      </summary>
      <div className="add-body">{children}</div>
    </details>
  );
}
