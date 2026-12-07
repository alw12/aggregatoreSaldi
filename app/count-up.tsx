"use client";

import { useLayoutEffect, useRef } from "react";

const FMT = new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" });

/** Importo diviso in parte intera e centesimi (questi in tono minore). */
function split(value: number): [string, string] {
  const parts = FMT.formatToParts(value);
  const i = parts.findIndex((p) => p.type === "decimal");
  if (i === -1) return [parts.map((p) => p.value).join(""), ""];
  return [parts.slice(0, i).map((p) => p.value).join(""), parts.slice(i).map((p) => p.value).join("")];
}

/**
 * Il totale grande. Al primo disegno è già quello giusto (anche senza JavaScript); quando cambia,
 * per esempio con l'aggiornamento automatico della Panoramica, scorre dal vecchio al nuovo valore.
 */
export function CountUp({ value }: { value: number }) {
  const head = useRef<HTMLSpanElement>(null);
  const tail = useRef<HTMLSpanElement>(null);
  const shown = useRef<number | null>(null);

  useLayoutEffect(() => {
    const paint = (n: number) => {
      const [h, t] = split(n);
      if (head.current) head.current.textContent = h;
      if (tail.current) tail.current.textContent = t;
      shown.current = n;
    };
    const from = shown.current;
    if (from === null || from === value || matchMedia("(prefers-reduced-motion: reduce)").matches) {
      paint(value);
      return;
    }
    const t0 = performance.now();
    const D = 900;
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
  }, [value]);

  const [h, t] = split(value);
  return (
    <>
      <span ref={head}>{h}</span>
      <span ref={tail} className="cents">{t}</span>
    </>
  );
}
