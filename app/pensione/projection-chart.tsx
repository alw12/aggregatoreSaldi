"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { ProjectionPoint } from "@/lib/pension-projection";

const tick = new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", notation: "compact", maximumFractionDigits: 0 });
const full = new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: "always" });

const H = 220;
const PAD = { top: 14, right: 14, bottom: 26, left: 52 };
/** Tre scenari: prudente, intermedio (in evidenza, con l'area), ottimista. */
const SLOTS = ["pc-low", "pc-mid", "pc-high"];

/**
 * Il fondo da oggi alla pensione in euro di oggi: tre scenari di rendimento e, tratteggiato, quanto avrai versato.
 * Crosshair e dettaglio al passaggio (mouse, tocco o frecce).
 */
export function ProjectionChart({ points, rates }: { points: ProjectionPoint[]; rates: number[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(260, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const geo = useMemo(() => {
    const hi = Math.max(...points.map((p) => Math.max(p.paidReal, ...p.values))) * 1.08;
    const iw = width - PAD.left - PAD.right;
    const ih = H - PAD.top - PAD.bottom;
    const x = (i: number) => PAD.left + (points.length === 1 ? iw / 2 : (i / (points.length - 1)) * iw);
    const y = (v: number) => PAD.top + (1 - v / hi) * ih;
    const line = (pick: (p: ProjectionPoint) => number) => points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(pick(p)).toFixed(1)}`).join("");
    const lines = rates.map((_, k) => line((p) => p.values[k]));
    const paid = line((p) => p.paidReal);
    // Area tra lo scenario prudente e quello ottimista: la forbice delle possibilità
    const band =
      points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.values[rates.length - 1]).toFixed(1)}`).join("") +
      points.map((_, j) => { const i = points.length - 1 - j; return `L${x(i).toFixed(1)},${y(points[i].values[0]).toFixed(1)}`; }).join("") + "Z";
    return { x, y, lines, paid, band, iw, ih, ticks: [hi * 0.25, hi * 0.5, hi * 0.75] };
  }, [points, rates, width]);

  const pick = (clientX: number) => {
    const rect = ref.current?.getBoundingClientRect();
    if (!rect) return;
    const rel = (clientX - rect.left - PAD.left) / geo.iw;
    setHover(Math.min(points.length - 1, Math.max(0, Math.round(rel * (points.length - 1)))));
  };

  const first = points[0];
  const last = points[points.length - 1];
  const h = hover !== null ? points[hover] : null;
  // Le etichette degli anni: inizio, fine e qualche decina in mezzo
  // (solo dove c'è posto: almeno 44 px dagli estremi e tra loro)
  const step = points.length > 30 ? 10 : points.length > 12 ? 5 : 2;
  const marks: { p: ProjectionPoint; i: number }[] = [];
  for (let i = 1; i < points.length - 1; i++) {
    if (points[i].year % step) continue;
    const x = geo.x(i);
    const prev = marks.length ? geo.x(marks[marks.length - 1].i) : geo.x(0);
    if (x - prev >= 44 && geo.x(points.length - 1) - x >= 44) marks.push({ p: points[i], i });
  }

  return (
    <div
      ref={ref}
      className="trend pchart"
      tabIndex={0}
      role="img"
      aria-label={`Fondo pensione dal ${first.year} al ${last.year}, in euro di oggi: ${rates.map((r, k) => `al ${Math.round(r * 100)}% ${full.format(last.values[k])}`).join(", ")}; versato ${full.format(last.paidReal)}`}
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
        {geo.ticks.map((t) => (
          <g key={t}>
            <line className="grid" x1={PAD.left} x2={width - PAD.right} y1={geo.y(t)} y2={geo.y(t)} />
            <text className="tick" x={PAD.left - 8} y={geo.y(t)} dy="0.35em" textAnchor="end">{tick.format(t)}</text>
          </g>
        ))}
        <text className="tick" x={PAD.left} y={H - 6}>{first.year}</text>
        {marks.map(({ p, i }) => (
          <text key={p.year} className="tick" x={geo.x(i)} y={H - 6} textAnchor="middle">{p.year}</text>
        ))}
        <text className="tick" x={width - PAD.right} y={H - 6} textAnchor="end">{last.year}</text>
        <path className="pc-band" d={geo.band} />
        <path className="pc-paid" d={geo.paid} pathLength={1} />
        {geo.lines.map((d, k) => (
          <path key={k} className={`pc-line ${SLOTS[k] ?? ""}`} d={d} pathLength={1} style={{ ["--k" as string]: k }} />
        ))}
        {h ? (
          <>
            <line className="crosshair" x1={geo.x(hover!)} x2={geo.x(hover!)} y1={PAD.top} y2={PAD.top + geo.ih} />
            {h.values.map((v, k) => <circle key={k} className={`pc-dot ${SLOTS[k] ?? ""}`} cx={geo.x(hover!)} cy={geo.y(v)} r={4} />)}
          </>
        ) : (
          last.values.map((v, k) => <circle key={k} className={`pc-dot pc-end ${SLOTS[k] ?? ""}`} cx={geo.x(points.length - 1)} cy={geo.y(v)} r={4} style={{ ["--k" as string]: k }} />)
        )}
      </svg>
      {h && (
        <div className="tooltip pc-tip" style={{ translate: `${Math.min(width - 190, Math.max(0, geo.x(hover!) - 90))}px 0px` }}>
          <div className="tooltip-date">{h.year}{h.age !== null ? `, a ${h.age} anni` : ""}</div>
          {[...rates.keys()].reverse().map((k) => (
            <div key={k} className="pc-tip-row">
              <span className={`pc-key ${SLOTS[k] ?? ""}`} aria-hidden />
              al {Math.round(rates[k] * 100)}% <strong>{full.format(h.values[k])}</strong>
            </div>
          ))}
          <div className="pc-tip-row muted">versato {full.format(h.paidReal)}</div>
        </div>
      )}
    </div>
  );
}
