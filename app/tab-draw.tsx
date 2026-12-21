"use client";

import { useLayoutEffect, useRef } from "react";

// Il gruppo di cui l'icona è già stata disegnata: resta tra una pagina e l'altra (stesso JavaScript)
let drawn: string | null = null;

/**
 * Accende il disegno dell'icona sulla barra in basso solo quando cambia il gruppo. Lo scheletro di
 * caricamento e la pagina montano ciascuno la propria barra: senza questo l'icona si disegnerebbe
 * due volte di fila, e di nuovo a ogni pagina dello stesso gruppo.
 */
export function TabDraw({ active }: { active: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const bar = ref.current?.closest(".tabbar");
    if (!bar || drawn === active) return;
    drawn = active;
    bar.classList.add("draw");
  }, [active]);
  return <span ref={ref} hidden />;
}
