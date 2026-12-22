"use client";

import { usePathname } from "next/navigation";
import { useLayoutEffect, useRef } from "react";
import { changeTone, digitRolls } from "@/lib/motion";

const FMT = new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" });
const EASE = "cubic-bezier(.22, 1, .36, 1)";
const DIGITS = "0123456789";

/** I caratteri dell'importo, con il punto in cui cominciano i centesimi (in tono minore). */
function chars(value: number): { text: string[]; cents: number } {
  const parts = FMT.formatToParts(value);
  const i = parts.findIndex((p) => p.type === "decimal");
  const head = (i === -1 ? parts : parts.slice(0, i)).map((p) => p.value).join("");
  const tail = i === -1 ? "" : parts.slice(i).map((p) => p.value).join("");
  return { text: [...head, ...tail], cents: [...head].length };
}

/** L'ultimo totale visto su ogni pagina: solo in memoria, tornando si vede cosa è cambiato nel frattempo. */
const lastSeen = new Map<string, number>();

/**
 * Il totale grande, come un contatore meccanico: ogni cifra è un rullo da 0 a 9. Girano solo le cifre che cambiano,
 * da destra a sinistra, e l'importo si accende per un attimo di verde o di rosso (`good`: da che parte è una buona
 * notizia; "none" per cifre che cambiano perché guardi un altro periodo). Aprendo la pagina il totale è già lì,
 * fermo: gira se i soldi si sono mossi da quando l'hai visto l'ultima volta. Con "riduci movimento" niente rulli;
 * con gli importi nascosti niente colore. Gli screen reader leggono l'importo intero, non i rulli.
 */
export function CountUp({ value, good = "up" }: { value: number; good?: "up" | "down" | "none" }) {
  const root = useRef<HTMLSpanElement>(null);
  const page = usePathname();
  const prev = useRef<number | null>(null);
  const { text, cents } = chars(value);

  useLayoutEffect(() => {
    const el = root.current;
    const before = prev.current ?? (good === "none" ? null : lastSeen.get(page)) ?? null;
    prev.current = value;
    lastSeen.set(page, value);
    if (!el || before === null || before === value || !el.animate || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    // Niente pulizia all'uscita dell'effetto: in sviluppo React lo esegue due volte e fermerebbe i rulli.
    // Un rullo ancora in corsa viene sostituito quando ne parte uno nuovo.
    const strips = [...el.querySelectorAll<HTMLElement>(".odo-strip")];
    const changed = digitRolls(FMT.format(before), FMT.format(value));
    let order = changed.filter((from) => from !== null).length;
    changed.forEach((from, k) => {
      const strip = strips[k];
      if (from === null || !strip) return;
      order--;
      strip.getAnimations().forEach((a) => a.cancel());
      strip.animate([{ transform: `translateY(${-from * 10}%)` }, { transform: `translateY(${-Number(strip.dataset.d) * 10}%)` }], {
        duration: 480,
        delay: order * 30,
        easing: EASE,
        fill: "backwards",
      });
    });
    const tone = good === "none" ? null : changeTone(before, value, good);
    if (tone && !document.documentElement.dataset.private) {
      const color = getComputedStyle(el).getPropertyValue(`--${tone}`);
      const rest = getComputedStyle(el).color;
      el.animate([{ color }, { color, offset: 0.4 }, { color: rest }], { duration: 1200, easing: "ease" });
    }
  }, [value, page, good]);

  return (
    <span ref={root} className="odo">
      <span className="sr-only">{FMT.format(value)}</span>
      {text.map((c, i) => {
        const cls = i >= cents ? "cents" : undefined;
        if (!DIGITS.includes(c)) return <span key={i} className={cls} aria-hidden>{c}</span>;
        return (
          <span key={i} className={`odo-d${cls ? ` ${cls}` : ""}`} aria-hidden>
            <span className="odo-strip" data-d={c} style={{ transform: `translateY(${-Number(c) * 10}%)` }}>
              {DIGITS.split("").map((d) => <span key={d}>{d}</span>)}
            </span>
          </span>
        );
      })}
    </span>
  );
}
