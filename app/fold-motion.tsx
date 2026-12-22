"use client";

import { useEffect } from "react";

const MS = 200; // --t-ui
const EASE = "cubic-bezier(.22, 1, .36, 1)";

/** L'altezza della riga in uno dei due stati, bordi compresi. Lo stato torna com'era prima del disegno. */
function heightWhen(el: HTMLDetailsElement, open: boolean): number {
  const was = el.open;
  el.open = open;
  const h = el.offsetHeight;
  el.open = was;
  return h;
}

/**
 * Le righe apribili (`<details>`) di tutta l'app si aprono e si chiudono scorrendo, invece che di colpo. Un solo
 * ascoltatore per tutte: i `<details>` restano HTML del server e senza JavaScript funzionano lo stesso.
 * Un secondo tocco a metà riparte dall'altezza del momento. Dalla tastiera e con "riduci movimento" cambiano subito.
 */
export function FoldMotion() {
  useEffect(() => {
    const running = new Map<HTMLDetailsElement, { anim: Animation; opening: boolean }>();
    const onClick = (e: MouseEvent) => {
      // detail 0: Invio o Spazio
      if (e.defaultPrevented || e.button !== 0 || e.detail === 0 || !(e.target instanceof Element)) return;
      const summary = e.target.closest("summary");
      const el = summary?.parentElement;
      if (!summary || !(el instanceof HTMLDetailsElement) || !el.animate || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      // Un pulsante o un link dentro la testata fa il suo lavoro, non apre la riga
      if (e.target.closest("a, button, input, select, label")) return;
      e.preventDefault();

      const before = running.get(el);
      const from = el.offsetHeight;
      const opening = before ? !before.opening : !el.open;
      before?.anim.cancel();

      const to = heightWhen(el, opening);
      el.open = true; // chiudendo, il contenuto resta visibile fino alla fine
      el.toggleAttribute("data-closing", !opening);
      el.style.overflow = "clip";
      const anim = el.animate([{ height: `${from}px` }, { height: `${to}px` }], { duration: MS, easing: EASE });
      running.set(el, { anim, opening });
      anim.onfinish = () => {
        running.delete(el);
        el.open = opening;
        el.removeAttribute("data-closing");
        el.style.overflow = "";
      };
    };
    document.addEventListener("click", onClick);
    return () => {
      document.removeEventListener("click", onClick);
      running.forEach(({ anim }) => anim.finish());
    };
  }, []);
  return null;
}
