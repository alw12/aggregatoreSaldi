import type { ReactNode } from "react";
import { ringRatio, stackSegments } from "@/lib/screen-view";

/**
 * Pezzi di presentazione delle schermate Portafoglio, Buoni, Carte, Stipendio, Salute e Scadenze: la stessa carta
 * della Panoramica, pillole, barre divise, anelli e righe che si aprono al tocco. Solo server, niente JavaScript:
 * le righe sono `<details>`. Stile in globals.css, sezione "Schermate ripensate".
 */

const money = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: "always" }).format(n);
const share = (n: number) => new Intl.NumberFormat("it-IT", { style: "percent", maximumFractionDigits: 0 }).format(n);
const pct = (n: number) => new Intl.NumberFormat("it-IT", { style: "percent", maximumFractionDigits: 1, signDisplay: "always" }).format(n);
const signed = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always", signDisplay: "always" }).format(n);

/** La carta in sfumatura in cima alla pagina, come quella del patrimonio nella Panoramica. */
export function HeroCard({ label, value, stamp, chips, children }: { label: string; value: ReactNode; stamp?: ReactNode; chips?: ReactNode; children?: ReactNode }) {
  return (
    <section className="hero balance-card" aria-label={label}>
      <span className="balance-shine" aria-hidden />
      <div className="hero-top">
        <span className="hero-label">{label}</span>
        {stamp && <span className="hero-stamp">{stamp}</span>}
      </div>
      <div className="hero-value">{value}</div>
      {chips && <div className="hero-chips">{chips}</div>}
      {children}
    </section>
  );
}

/** Guadagno o perdita in percentuale, con il segno scritto; l'importo nel titolo. Senza costo, niente. */
export function GainPill({ gain, cost }: { gain: number | null; cost: number | null }) {
  if (gain === null || !cost) return null;
  return (
    <span className={`pill ${gain >= 0 ? "up" : "down"}`} title={`${signed(gain)} su ${money(cost)} investiti`}>
      {gain >= 0 ? "▲" : "▼"} {pct(gain / cost)}
    </span>
  );
}

/** Una barra sola divisa nelle sue voci, con sotto la legenda: importo e quota di ognuna. */
export function StackBar({ caption, rows }: { caption: ReactNode; rows: { key: string; label: string; value: number; color?: string }[] }) {
  const segs = stackSegments(rows);
  if (!segs.length) return null;
  // Il colore della voce se la pagina lo fissa (lo stesso del tondo nelle righe), altrimenti per posizione
  const colors = new Map(rows.map((r) => [r.key, r.color]));
  const color = (i: number) => colors.get(segs[i].key) ?? `var(--c${(i % 8) + 1})`;
  return (
    <figure className="stack">
      <figcaption className="chart-title">{caption}</figcaption>
      <div className="stack-bar" role="img" aria-label={segs.map((s) => `${s.label} ${share(s.share)}`).join(", ")}>
        {segs.map((s, i) => (
          <span key={s.key} className="stack-seg" style={{ width: `${s.share * 100}%`, background: color(i) }} />
        ))}
      </div>
      <ul className="stack-legend">
        {segs.map((s, i) => (
          <li key={s.key}>
            <span className="stack-dot" style={{ background: color(i) }} aria-hidden />
            <span className="stack-label">{s.label}</span>
            <span className="stack-value">
              {money(s.value)} <span className="stack-share">{share(s.share)}</span>
            </span>
          </li>
        ))}
      </ul>
    </figure>
  );
}

/** Un anello che si riempie fino a `value` su `max`, con il contenuto al centro. */
export function Ring({ value, max, label, size = 120, tone = "accent", children }: { value: number; max: number; label: string; size?: number; tone?: "accent" | "pos" | "neg"; children?: ReactNode }) {
  const stroke = size >= 100 ? 10 : 6;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <span className={`ring ${tone}`} style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label}>
        <circle className="ring-track" cx={size / 2} cy={size / 2} r={r} strokeWidth={stroke} fill="none" />
        <circle
          className="ring-arc"
          cx={size / 2}
          cy={size / 2}
          r={r}
          strokeWidth={stroke}
          fill="none"
          strokeLinecap="round"
          strokeDasharray={`${c * ringRatio(value, max)} ${c}`}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      {children && <span className="ring-center">{children}</span>}
    </span>
  );
}

/** Una barra di avanzamento sottile, con etichetta per chi legge lo schermo. */
export function Progress({ ratio, label }: { ratio: number; label: string }) {
  const r = Math.min(1, Math.max(0, ratio));
  return (
    <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(r * 100)} aria-label={label}>
      <span style={{ width: `${Math.max(2, r * 100)}%` }} />
    </div>
  );
}

/** Una riga che si apre al tocco: in testa quello che si legge sempre, dentro dettagli e azioni. */
export function RowFold({ head, children }: { head: ReactNode; children: ReactNode }) {
  return (
    <details className="row-fold">
      <summary>
        {head}
        <span className="row-chev" aria-hidden />
      </summary>
      <div className="row-fold-body">{children}</div>
    </details>
  );
}
