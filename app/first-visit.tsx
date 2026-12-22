"use client";

import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect } from "react";
import { SEEN } from "@/lib/motion";

// Sul server useLayoutEffect non esiste; nel browser serve prima del disegno
const useBeforePaint = typeof window === "undefined" ? useEffect : useLayoutEffect;

/**
 * Grafici, barre e anelli si disegnano solo la prima volta che apri una pagina nella sessione: qui si aggiorna
 * `<html data-fresh>` a ogni navigazione, e il CSS ("Movimento") fa il resto. Un cambio di periodo o un filtro
 * restano sulla stessa pagina, quindi non contano. Senza JavaScript o senza sessionStorage è tutto già disegnato.
 */
export function FirstVisit() {
  const path = usePathname();
  useBeforePaint(() => {
    const html = document.documentElement;
    if (html.dataset.page === path) return;
    html.dataset.page = path;
    try {
      const fresh = !sessionStorage.getItem(SEEN + path);
      if (fresh) sessionStorage.setItem(SEEN + path, "1");
      html.toggleAttribute("data-fresh", fresh);
    } catch {
      html.removeAttribute("data-fresh");
    }
  }, [path]);

  // Passando da una scheda all'altra dello stesso riquadro ("Oggi", "Sui conti"…) i grafici sono già pronti
  useEffect(() => {
    const settle = (e: Event) => {
      if (e.target instanceof HTMLInputElement && e.target.classList.contains("tab-input")) document.documentElement.removeAttribute("data-fresh");
    };
    document.addEventListener("change", settle);
    return () => document.removeEventListener("change", settle);
  }, []);
  return null;
}
