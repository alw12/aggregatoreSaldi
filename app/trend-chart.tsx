"use client";

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { animate, motion, useReducedMotion, useSpring, useTransform } from "motion/react";
import { lerpYs, resample } from "@/lib/motion";

type Point = { date: string; value: number };
type Unit = "eur" | "pct";

const FORMAT: Record<Unit, { tick: Intl.NumberFormat; full: Intl.NumberFormat }> = {
  eur: {
    tick: new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: "always" }),
    full: new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" }),
  },
  pct: {
    tick: new Intl.NumberFormat("it-IT", { style: "percent", maximumFractionDigits: 0 }),
    full: new Intl.NumberFormat("it-IT", { style: "percent", maximumFractionDigits: 1 }),
  },
};
const day = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("it-IT", { day: "numeric", month: "short", timeZone: "UTC" });
const ROME = { timeZone: "Europe/Rome" } as const;
/** Le date sono giorni (YYYY-MM-DD) o istanti ISO: per questi conta l'ora, e il giorno solo nel dettaglio. */
const when = (iso: string, full = false) =>
  iso.length <= 10
    ? day(iso)
    : new Date(iso).toLocaleString("it-IT", { ...ROME, hour: "2-digit", minute: "2-digit", ...(full ? { day: "numeric", month: "short" } : {}) });

const H = 180;
const PAD = { top: 12, right: 12, bottom: 24, left: 64 };
/** Il cursore scivola da un punto all'altro con una molla: rapido, senza rimbalzo visibile. */
const SPRING = { stiffness: 520, damping: 44, mass: 0.6 };
const TIP_W = 150;
const BASE = H - PAD.bottom;

const lineOf = (xs: number[], ys: number[]) => xs.map((x, i) => `${i ? "L" : "M"}${x.toFixed(1)},${ys[i].toFixed(1)}`).join("");
const areaOf = (xs: number[], line: string) => `${line}L${xs[xs.length - 1].toFixed(1)},${BASE}L${xs[0].toFixed(1)},${BASE}Z`;

/**
 * Andamento nel tempo: linea + crosshair e tooltip al passaggio (mouse, tocco o tastiera). Il valore mostrato è
 * sempre quello di un punto vero; crosshair, punto e tooltip ci arrivano con una molla (Motion), e la parte di
 * linea dopo il cursore si attenua, così si legge "fin qui". Quando cambiano i dati (un altro periodo, un punto nuovo)
 * la linea si trasforma da quella di prima invece di ridisegnarsi. Con "riduci movimento" tutto salta senza molla.
 */
/** `threshold`: una linea tratteggiata orizzontale (es. la soglia sotto cui avvisare). */
export function TrendChart({ points, unit = "eur", label, slot = 1, threshold = null }: { points: Point[]; unit?: Unit; label: string; slot?: 1 | 2 | 3 | 4 | "debt"; threshold?: number | null }) {
  const eur = (n: number) => FORMAT[unit].tick.format(n);
  const eurFull = (n: number) => FORMAT[unit].full.format(n);
  const ref = useRef<HTMLDivElement>(null);
  // Sfumatura sotto la linea: un id per grafico, il colore viene dal CSS (stop-color)
  const uid = useId().replace(/\W/g, "");
  const fillId = `tf${uid}`;
  const maskId = `tm${uid}`;
  const reduce = useReducedMotion();
  const sx = useSpring(0, SPRING);
  const sy = useSpring(0, SPRING);
  const was = useRef(false);
  const [width, setWidth] = useState(640);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(240, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const geo = useMemo(() => {
    const vals = [...points.map((p) => p.value), ...(threshold !== null ? [threshold] : [])];
    let lo = Math.min(...vals);
    let hi = Math.max(...vals);
    const minSpan = unit === "pct" ? 0.1 : 100;
    if (hi - lo < minSpan) {
      lo -= (minSpan - (hi - lo)) / 2;
      hi = lo + minSpan;
    }
    const pad = (hi - lo) * 0.12;
    lo -= pad;
    hi += pad;
    if (unit === "pct") {
      lo = Math.max(0, lo);
      hi = Math.min(1, hi);
    }
    const iw = width - PAD.left - PAD.right;
    const ih = H - PAD.top - PAD.bottom;
    const x = (i: number) => PAD.left + (points.length === 1 ? iw / 2 : (i / (points.length - 1)) * iw);
    const y = (v: number) => PAD.top + (1 - (v - lo) / (hi - lo)) * ih;
    const ticks = [lo + (hi - lo) * 0.15, (lo + hi) / 2, hi - (hi - lo) * 0.15];
    const xs = points.map((_, i) => x(i));
    const ys = points.map((p) => y(p.value));
    const path = lineOf(xs, ys);
    return { x, y, ticks, xs, ys, path, area: areaOf(xs, path), iw, ih };
  }, [points, width, unit, threshold]);

  // La linea a schermo in questo momento: da lì riparte la prossima trasformazione, anche se una è a metà
  const line = useRef<SVGPathElement>(null);
  const area = useRef<SVGPathElement>(null);
  const end = useRef<SVGCircleElement>(null);
  const shown = useRef<{ data: string; ys: number[] } | null>(null);
  const data = points.map((p) => `${p.date}:${p.value}`).join();
  useLayoutEffect(() => {
    const before = shown.current;
    const draw = (ys: number[]) => {
      shown.current = { data, ys };
      const d = lineOf(geo.xs, ys);
      line.current?.setAttribute("d", d);
      area.current?.setAttribute("d", areaOf(geo.xs, d));
      end.current?.setAttribute("cy", ys[ys.length - 1].toFixed(1));
    };
    // Stessi dati (primo disegno, larghezza cambiata): la linea è già al suo posto
    if (!before || before.data === data || reduce) {
      draw(geo.ys);
      return;
    }
    const from = resample(before.ys, geo.ys.length);
    draw(from);
    const run = animate(0, 1, { duration: 0.32, ease: [0.22, 1, 0.36, 1], onUpdate: (t) => draw(lerpYs(from, geo.ys, t)) });
    return () => run.stop();
  }, [data, geo, reduce]);

  // Il primo punto toccato compare lì dov'è; dopo, la molla porta da un punto all'altro
  useEffect(() => {
    if (hover === null) {
      was.current = false;
      return;
    }
    const tx = geo.x(hover);
    const ty = geo.y(points[hover].value);
    if (!was.current || reduce) {
      sx.jump(tx);
      sy.jump(ty);
    } else {
      sx.set(tx);
      sy.set(ty);
    }
    was.current = true;
  }, [hover, geo, points, reduce, sx, sy]);

  const tipX = useTransform(sx, (v) => Math.min(width - TIP_W, Math.max(0, v - TIP_W / 2)));
  // Sopra il punto, lasciandolo scoperto; se non c'è spazio, sotto
  const tipY = useTransform(sy, (v) => (v - 72 >= 0 ? v - 72 : v + 16));

  const pick = (clientX: number) => {
    const rect = ref.current?.getBoundingClientRect();
    if (!rect || points.length === 0) return;
    const rel = (clientX - rect.left - PAD.left) / geo.iw;
    setHover(Math.min(points.length - 1, Math.max(0, Math.round(rel * (points.length - 1)))));
  };

  const h = hover !== null ? points[hover] : null;
  const first = points[0];
  const last = points[points.length - 1];

  return (
    <div
      ref={ref}
      className={`trend slot${slot}`}
      tabIndex={0}
      role="img"
      aria-label={`${label} dal ${when(first.date, true)} al ${when(last.date, true)}: da ${eurFull(first.value)} a ${eurFull(last.value)}`}
      onPointerMove={(e) => pick(e.clientX)}
      onPointerDown={(e) => pick(e.clientX)}
      onPointerLeave={() => setHover(null)}
      onBlur={() => setHover(null)}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft") setHover((v) => Math.max(0, (v ?? points.length) - 1));
        if (e.key === "ArrowRight") setHover((v) => Math.min(points.length - 1, (v ?? -1) + 1));
        if (e.key === "Escape") setHover(null);
      }}
    >
      <svg width={width} height={H} aria-hidden>
        <defs>
          <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
            <stop className="trend-stop" offset="0" />
            <stop className="trend-stop end" offset="1" />
          </linearGradient>
          {/* Dopo il cursore la linea resta, ma in tono minore (la maschera segue la stessa molla) */}
          <mask id={maskId} maskUnits="userSpaceOnUse" x={0} y={0} width={width} height={H}>
            <rect width={width} height={H} fill="#fff" />
            {h && <motion.rect className="trend-veil" width={width} height={H} fill="#3a3a3a" style={{ x: sx }} />}
          </mask>
        </defs>
        {geo.ticks.map((t) => (
          <g key={t}>
            <line className="grid" x1={PAD.left} x2={width - PAD.right} y1={geo.y(t)} y2={geo.y(t)} />
            <text className="tick" x={PAD.left - 8} y={geo.y(t)} dy="0.35em" textAnchor="end">{eur(t)}</text>
          </g>
        ))}
        <text className="tick" x={PAD.left} y={H - 6}>{when(first.date)}</text>
        {points.length > 1 && <text className="tick" x={width - PAD.right} y={H - 6} textAnchor="end">{when(last.date)}</text>}
        {threshold !== null && <line className="trend-threshold" x1={PAD.left} x2={width - PAD.right} y1={geo.y(threshold)} y2={geo.y(threshold)} />}
        <g mask={`url(#${maskId})`}>
          <path ref={area} className="trend-area" d={geo.area} fill={`url(#${fillId})`} />
          {/* pathLength 1: la linea si disegna da sinistra (globals.css), qualunque sia la sua lunghezza */}
          <path ref={line} className="trend-line" d={geo.path} pathLength={1} />
        </g>
        {h && (
          <>
            <motion.line className="crosshair" x1={0} x2={0} y1={PAD.top} y2={PAD.top + geo.ih} style={{ x: sx }} />
            <motion.circle className="trend-dot" cx={0} cy={0} r={4.5} style={{ x: sx, y: sy }} />
          </>
        )}
        {!h && <circle ref={end} className="trend-dot trend-last" cx={geo.x(points.length - 1)} cy={geo.y(last.value)} r={4} />}
      </svg>
      {h && (
        <motion.div className="tooltip" style={{ x: tipX, y: tipY }}>
          <div className="tooltip-date">{when(h.date, true)}</div>
          <div className="tooltip-value">{eurFull(h.value)}</div>
        </motion.div>
      )}
    </div>
  );
}
