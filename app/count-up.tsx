"use client";

import { useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";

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

const noop = () => () => {};

/** Una volta per sessione per pagina: tornando su una pagina già vista la cifra non riparte da zero. */
function firstTimeHere(): boolean {
  try {
    const key = `saldi:counted:${location.pathname}`;
    if (sessionStorage.getItem(key)) return false;
    sessionStorage.setItem(key, "1");
    return true;
  } catch {
    return false;
  }
}

/**
 * Il totale grande, come un contatore meccanico: ogni cifra è un rullo da 0 a 9 che scorre fino al suo valore.
 * Al primo disegno è già quello giusto (anche senza JavaScript: il rullo è fermo sulla cifra giusta). I rulli
 * girano quando il valore cambia (aggiornamento automatico della Panoramica: si vede *quali* cifre sono
 * cambiate) e, la prima volta nella sessione che arrivi sulla pagina dal menu, partono da zero, da destra a
 * sinistra a 40 ms l'uno dall'altro. Solo transform (il rullo scorre del 10% della sua altezza per cifra);
 * con "riduci movimento" niente rulli. Gli screen reader leggono l'importo intero, non i rulli.
 */
export function CountUp({ value }: { value: number }) {
  const root = useRef<HTMLSpanElement>(null);
  const prev = useRef<string[] | null>(null);
  // false durante l'idratazione della pagina arrivata dal server, true se il componente nasce nel browser
  const inBrowser = useSyncExternalStore(noop, () => true, () => false);
  const [clientMount] = useState(inBrowser);
  const { text, cents } = chars(value);

  useLayoutEffect(() => {
    const el = root.current;
    const before = prev.current;
    prev.current = text;
    if (!el || matchMedia("(prefers-reduced-motion: reduce)").matches || !el.animate) return;
    // Da dove parte ogni rullo: la cifra di prima nella stessa posizione da destra, o zero
    const first = before === null;
    if (first && !(clientMount && value !== 0 && firstTimeHere())) return;
    const strips = [...el.querySelectorAll<HTMLElement>(".odo-strip")];
    const old = before ? before.filter((c) => DIGITS.includes(c)) : [];
    // Niente pulizia all'uscita dell'effetto: in sviluppo React lo esegue due volte e fermerebbe i rulli.
    // Un rullo ancora in corsa viene sostituito quando ne parte uno nuovo.
    strips.forEach((s, k) => {
      const to = Number(s.dataset.d);
      const fromRight = strips.length - 1 - k;
      const was = first ? 0 : Number(old[old.length - 1 - fromRight] ?? 0);
      if (was === to && !first) return;
      s.getAnimations().forEach((a) => a.cancel());
      s.animate([{ transform: `translateY(${-was * 10}%)` }, { transform: `translateY(${-to * 10}%)` }], {
        duration: first ? 800 : 700,
        delay: fromRight * 40,
        easing: EASE,
        fill: "backwards",
      });
    });
    // Solo quando cambia la cifra mostrata
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text.join(""), clientMount]);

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
