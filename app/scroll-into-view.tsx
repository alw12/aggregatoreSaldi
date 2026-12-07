"use client";

import { useEffect } from "react";

/**
 * Porta in vista l'elemento con questo id appena la pagina è arrivata. Serve dopo un modulo (es. un'etichetta
 * aggiunta a un movimento): con il caricamento a pezzi l'ancora "#id" arriva prima della riga e il browser non scorre.
 */
export function ScrollIntoView({ id }: { id: string }) {
  useEffect(() => {
    document.getElementById(id)?.scrollIntoView({ block: "center" });
  }, [id]);
  return null;
}
