"use client";

import { useEffect } from "react";

/** Le sezioni della pagina, sotto la testata. */
// (non la sezione che GSAP ferma sullo schermo: dentro un antenato traslato il pin non terrebbe)
const SECTIONS = ".container > :not(.masthead, .pin-spacer, .yr-story)";
/** Entrata di sezione (DESIGN.md): 12 px e opacità, 300 ms, l'easing di casa. */
const ENTER: Keyframe[] = [{ opacity: 0, transform: "translateY(12px)" }, { opacity: 1, transform: "none" }];
const TIMING: KeyframeAnimationOptions = { duration: 300, easing: "cubic-bezier(.22, 1, .36, 1)", fill: "backwards" };

/**
 * Alla prima visita della sessione (`<html data-fresh>`, app/first-visit.tsx) le sezioni sotto il bordo dello
 * schermo entrano quando ci arrivi scorrendo; insieme a loro
 * partono le animazioni di grafici e barre che contengono (in pausa al primo fotogramma fino a quel momento).
 * Il primo schermo invece arriva con la pagina, senza ritardi.
 *
 * Tutto con la Web Animations API: nessun attributo o classe cambia nel DOM, quindi niente differenze con
 * l'HTML del server mentre React idrata le parti che arrivano in streaming. Senza JavaScript, o con
 * "riduci movimento", si vede tutto subito.
 */
export function RevealOnView() {
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches || !("IntersectionObserver" in window) || !Element.prototype.animate) return;
    const seen = new WeakSet<Element>();
    const waiting = new Map<Element, Animation[]>();
    const play = (el: Element) => {
      waiting.get(el)?.forEach((a) => a.play());
      waiting.delete(el);
      io.unobserve(el);
    };
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) play(e.target);
      },
      { rootMargin: "0px 0px -8% 0px" },
    );
    const scan = () => {
      for (const el of document.querySelectorAll<HTMLElement>(SECTIONS)) {
        if (seen.has(el)) continue;
        seen.add(el);
        if (!("fresh" in document.documentElement.dataset)) continue;
        if (el.getBoundingClientRect().top < innerHeight * 0.92) continue;
        const enter = el.animate(ENTER, TIMING);
        enter.pause();
        // Grafici e barre della sezione: aspettano con lei, dal primo fotogramma
        const inner = el.getAnimations({ subtree: true }).filter((a) => a !== enter && "animationName" in a);
        for (const a of inner) {
          a.pause();
          a.currentTime = 0;
        }
        waiting.set(el, [enter, ...inner]);
        io.observe(el);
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
    // In stampa si vede tutto
    const all = () => [...waiting.keys()].forEach(play);
    addEventListener("beforeprint", all);
    return () => {
      cancelAnimationFrame(frame);
      mo.disconnect();
      io.disconnect();
      removeEventListener("beforeprint", all);
      all();
    };
  }, []);
  return null;
}
