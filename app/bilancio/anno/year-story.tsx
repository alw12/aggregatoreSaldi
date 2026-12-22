"use client";

import { useRef, type ReactNode } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";

// Una volta sola per tutta l'app (il modulo si valuta una volta)
gsap.registerPlugin(ScrollTrigger, useGSAP);

/** Le misure dipendono dai font: ricalcola quando sono caricati. */
function refreshAfterFonts() {
  document.fonts?.ready.then(() => ScrollTrigger.refresh());
}

/** Dove si ferma ogni scheda del mazzo, dal bordo alto (.is-stacked in globals.css). */
const STACK_TOP = 72;

export type LeadPart = { text: string; strong?: boolean };

/**
 * La frase che apre l'anno ("Nel 2026 sono entrati…"). Scorrendo si accende parola per parola, come se la
 * leggessi ad alta voce: la parte già letta è piena, il resto è in tono minore. Gli importi sono in grassetto
 * (e si sfocano con "nascondi importi"). Senza JavaScript o con "riduci movimento" è tutta accesa.
 */
export function YearLead({ parts }: { parts: LeadPart[] }) {
  const root = useRef<HTMLParagraphElement>(null);
  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        const words = gsap.utils.toArray<HTMLElement>(".yr-w", root.current);
        gsap.fromTo(
          words,
          { opacity: 0.18 },
          {
            opacity: 1,
            ease: "none",
            stagger: 0.1,
            scrollTrigger: { trigger: root.current, start: "top 82%", end: "bottom 48%", scrub: 0.4 },
          },
        );
        refreshAfterFonts();
      });
    },
    { scope: root },
  );

  // Parola per parola, tenendo insieme gli importi ("1.234 €" è una parola sola)
  return (
    <p ref={root} className="yr-lead">
      {parts.map((p, i) =>
        p.strong ? (
          <strong key={i} className="yr-w">{p.text}</strong>
        ) : (
          p.text.split(/(\s+)/).map((w, j) => (/^\s+$/.test(w) || !w ? w : <span key={`${i}-${j}`} className="yr-w">{w}</span>))
        ),
      )}
    </p>
  );
}

/**
 * Le schede dell'anno. Su schermi larghi la sezione si ferma e le schede scorrono di lato mentre scorri la
 * pagina (una barra sottile dice a che punto sei); su telefono e tablet si impilano una sull'altra come un
 * mazzo. Con "riduci movimento" niente di tutto questo: la griglia.
 */
export function FactsTrack({ count, children }: { count: number; children: ReactNode }) {
  const root = useRef<HTMLElement>(null);
  useGSAP(
    () => {
      const el = root.current;
      if (!el) return;
      const track = el.querySelector<HTMLElement>(".yr-facts")!;
      const bar = el.querySelector<HTMLElement>(".yr-progress > span")!;
      const mm = gsap.matchMedia();

      mm.add("(min-width: 1024px) and (prefers-reduced-motion: no-preference)", () => {
        el.classList.add("is-pinned");
        const distance = () => Math.max(0, track.scrollWidth - el.querySelector<HTMLElement>(".yr-window")!.clientWidth);
        const tl = gsap.timeline({
          scrollTrigger: {
            trigger: el,
            start: "center center",
            end: () => `+=${distance()}`,
            pin: true,
            scrub: 0.6,
            invalidateOnRefresh: true,
          },
        });
        const win = el.querySelector<HTMLElement>(".yr-window")!;
        tl.to(track, { x: () => -distance(), ease: "none", duration: 1 }, 0)
          .fromTo(bar, { scaleX: 0 }, { scaleX: 1, ease: "none", duration: 1 }, 0)
          // Sfumatura a sinistra appena qualcosa esce, a destra finché resta qualcosa da vedere
          .fromTo(win, { "--fade-l": "0px" }, { "--fade-l": "48px", duration: 0.06, ease: "none" }, 0)
          .fromTo(win, { "--fade-r": "48px" }, { "--fade-r": "0px", duration: 0.06, ease: "none" }, 0.94);
        // Le schede si scoprono mentre entrano nella finestra
        gsap.utils.toArray<HTMLElement>(".yr-fact", track).forEach((card, i) => {
          if (i < 3) return;
          gsap.from(card, {
            opacity: 0.25,
            ease: "none",
            scrollTrigger: { trigger: card, containerAnimation: tl, start: "left 98%", end: "left 70%", scrub: true },
          });
        });
        refreshAfterFonts();
        return () => el.classList.remove("is-pinned");
      });

      // Telefono e tablet: un mazzo. Ogni scheda si ferma in alto (position: sticky) e quella dopo le sale sopra,
      // mentre lei arretra: stringe appena e si attenua, seguendo il dito
      mm.add("(max-width: 1023px) and (prefers-reduced-motion: no-preference)", () => {
        el.classList.add("is-stacked");
        const cards = gsap.utils.toArray<HTMLElement>(".yr-fact", track);
        cards.slice(0, -1).forEach((card, i) => {
          gsap.to(card, {
            scale: 0.94,
            "--dim": 0.55,
            ease: "none",
            scrollTrigger: { trigger: cards[i + 1], start: "top 92%", end: () => `top ${STACK_TOP}px`, scrub: true, invalidateOnRefresh: true },
          });
        });
        refreshAfterFonts();
        return () => el.classList.remove("is-stacked");
      });
    },
    { scope: root },
  );

  return (
    <section ref={root} className="yr-story" aria-labelledby="yr-story-head">
      <h2 id="yr-story-head" className="yr-story-head">L’anno in {count} schede</h2>
      <div className="yr-window">{children}</div>
      <div className="yr-progress" aria-hidden><span /></div>
    </section>
  );
}
