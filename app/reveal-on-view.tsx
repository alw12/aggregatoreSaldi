"use client";

import { useEffect } from "react";

const SECTIONS = ".container > :not(.masthead):not([data-vw])";

/**
 * Le sezioni sotto il bordo dello schermo aspettano di essere viste: la loro entrata (e il disegno dei
 * grafici, il riempirsi delle barre) resta in pausa finché non ci arrivi scorrendo, invece di finire fuori
 * vista. Solo una classe in più: senza JavaScript, o con "riduci movimento", tutto appare come sempre.
 */
export function RevealOnView() {
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches || !("IntersectionObserver" in window)) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          e.target.classList.remove("vw-wait");
          io.unobserve(e.target);
        }
      },
      { rootMargin: "0px 0px -6% 0px" },
    );
    const scan = () => {
      // Sezioni già in attesa da un montaggio precedente (in sviluppo React monta l'effetto due volte e la
      // prima pulizia scollega l'osservatore): si tornano a osservare, se no resterebbero in pausa per sempre
      for (const el of document.querySelectorAll<HTMLElement>(".vw-wait")) io.observe(el);
      // Distanza dall'inizio della pagina: dopo un cambio di pagina si riparte dall'alto
      for (const el of document.querySelectorAll<HTMLElement>(SECTIONS)) {
        el.dataset.vw = "";
        if (el.getBoundingClientRect().top + scrollY > innerHeight * 0.95) {
          el.classList.add("vw-wait");
          io.observe(el);
        }
      }
    };
    let frame = 0;
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(() => ((frame = 0), scan()));
    };
    scan();
    // Pagine nuove (navigazione) e sezioni che arrivano dopo (streaming)
    const mo = new MutationObserver(schedule);
    mo.observe(document.body, { childList: true, subtree: true });
    return () => {
      cancelAnimationFrame(frame);
      mo.disconnect();
      io.disconnect();
    };
  }, []);
  return null;
}
