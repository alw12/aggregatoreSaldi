"use client";

import { useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";

const FMT = new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" });

/** Importo diviso in parte intera e centesimi (questi in tono minore). */
function split(value: number): [string, string] {
  const parts = FMT.formatToParts(value);
  const i = parts.findIndex((p) => p.type === "decimal");
  if (i === -1) return [parts.map((p) => p.value).join(""), ""];
  return [parts.slice(0, i).map((p) => p.value).join(""), parts.slice(i).map((p) => p.value).join("")];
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
 * Il totale grande. Al primo disegno è già quello giusto (anche senza JavaScript); quando cambia,
 * per esempio con l'aggiornamento automatico della Panoramica, scorre dal vecchio al nuovo valore.
 * Arrivando su una pagina dal menu (la prima volta nella sessione) sale da zero: lì la pagina è disegnata
 * dal browser, quindi la cifra non lampeggia. Al caricamento completo no, perché è già sullo schermo.
 */
export function CountUp({ value }: { value: number }) {
  const head = useRef<HTMLSpanElement>(null);
  const tail = useRef<HTMLSpanElement>(null);
  const shown = useRef<number | null>(null);
  // false durante l'idratazione della pagina arrivata dal server, true se il componente nasce nel browser
  // (lo stato tiene il valore del primo disegno: dopo l'idratazione diventerebbe true)
  const inBrowser = useSyncExternalStore(noop, () => true, () => false);
  const [clientMount] = useState(inBrowser);

  useLayoutEffect(() => {
    const paint = (n: number) => {
      const [h, t] = split(n);
      if (head.current) head.current.textContent = h;
      if (tail.current) tail.current.textContent = t;
      shown.current = n;
    };
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const first = shown.current === null;
    const from = first ? (clientMount && !reduce && value !== 0 && firstTimeHere() ? 0 : null) : shown.current;
    if (from === null || from === value || reduce) {
      paint(value);
      return;
    }
    const t0 = performance.now();
    const D = first ? 1100 : 900;
    let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / D);
      paint(from + (value - from) * (1 - (1 - k) ** 3));
      if (k < 1) raf = requestAnimationFrame(step);
    };
    paint(from);
    raf = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(raf);
      paint(value);
    };
  }, [value, clientMount]);

  const [h, t] = split(value);
  return (
    <>
      <span ref={head}>{h}</span>
      <span ref={tail} className="cents">{t}</span>
    </>
  );
}
