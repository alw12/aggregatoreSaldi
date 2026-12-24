/**
 * Grafici renderizzati sul server, in HTML/CSS: nessuna libreria, funzionano
 * anche senza JavaScript. Il tooltip è il `title` nativo di ogni segmento; i
 * valori sono comunque scritti accanto, quindi il colore non è mai l'unica
 * informazione.
 */

import type { ReactNode } from "react";

const eur = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" }).format(n);
const pct = (n: number) => new Intl.NumberFormat("it-IT", { style: "percent", maximumFractionDigits: 1 }).format(n);

export type Slot = 1 | 2 | 3 | 4 | 5;
export type Part = { key: string; label: string; value: number; slot: Slot; tag?: string };

/** I buoni postali rendono come un investimento ma si rimborsano quando vuoi: contano tra i soldi liquidi. */
export const BONDS_TAG = "liquidi, ma investiti";

/** Composizione del patrimonio: una barra impilata + legenda con importi e percentuali. */
export function AllocationBar({ parts }: { parts: Part[] }) {
  const shown = parts.filter((p) => p.value > 0);
  const sum = shown.reduce((s, p) => s + p.value, 0);
  if (sum <= 0) return null;
  return (
    <figure className="alloc" aria-label="Composizione del patrimonio">
      <div className="alloc-bar" role="img" aria-label={shown.map((p) => `${p.label} ${pct(p.value / sum)}`).join(", ")}>
        {shown.map((p) => (
          <span
            key={p.key}
            className={`alloc-seg s${p.slot}`}
            style={{ flexGrow: p.value / sum }}
            title={`${p.label}: ${eur(p.value)} (${pct(p.value / sum)})`}
          />
        ))}
      </div>
      <figcaption className="alloc-legend">
        {shown.map((p) => (
          <div key={p.key} className="alloc-item">
            <span className={`swatch s${p.slot}`} aria-hidden />
            <span className="alloc-label">
              {p.label}
              {p.tag && <span className="split-tag">{p.tag}</span>}
            </span>
            <span className="alloc-pct">{pct(p.value / sum)}</span>
            <span className="alloc-value">{eur(p.value)}</span>
          </div>
        ))}
      </figcaption>
    </figure>
  );
}

/** Importi e quote che arrotondati verrebbero 0,00 € o 0%: scritti come "< 0,01 €" e "< 0,1%". */
const money = (n: number) => (n > 0 && n < 0.005 ? "< 0,01 €" : eur(n));
const share = (n: number) => (n > 0 && n < 0.001 ? "< 0,1%" : pct(n));

export type BarRow = { key: string; label: string; value: number; sub?: ReactNode };

/**
 * Barre orizzontali ordinate per valore, con l'importo scritto a fine barra e sotto la quota sul totale.
 * `sub` aggiunge una riga di dettaglio sotto il nome (quote, guadagno, data…).
 * `slot` dà alle barre il colore della voce che rappresentano (es. 4 = beni); `debt` il rosso dei debiti.
 */
export function HoldingBars({ rows, caption, note, slot = 1, debt = false }: { rows: BarRow[]; caption: string; note?: ReactNode; slot?: Slot; debt?: boolean }) {
  const sorted = rows.filter((r) => r.value > 0).sort((a, b) => b.value - a.value);
  const max = sorted[0]?.value ?? 0;
  const total = sorted.reduce((s, r) => s + r.value, 0);
  if (max <= 0) return null;
  return (
    <figure className={`hbars slot${slot}${debt ? " debt" : ""}`}>
      <figcaption>
        <div className="chart-title">{caption}</div>
        {note && <p className="chart-note" style={{ margin: "2px 0 0" }}>{note}</p>}
      </figcaption>
      {sorted.map((r) => (
        <div key={r.key} className="hbar" title={`${r.label}: ${money(r.value)} (${share(r.value / total)})`}>
          <span className="hbar-label">
            {r.label}
            {r.sub && <span className="hbar-sub">{r.sub}</span>}
          </span>
          <span className="hbar-value">
            {money(r.value)}
            {sorted.length > 1 && <span className="hbar-pct">{share(r.value / total)}</span>}
          </span>
          <span className="hbar-track">
            <span className="hbar-fill" style={{ width: `${Math.max(1.5, (r.value / max) * 100)}%` }} />
          </span>
        </div>
      ))}
    </figure>
  );
}

/** Quanto plafond è usato: una traccia con il riempimento. */
export function Meter({ used, limit, label }: { used: number; limit: number; label: string }) {
  const ratio = Math.min(1, Math.max(0, used / limit));
  const high = ratio >= 0.9;
  return (
    <div className="meter" title={`${label}: ${eur(used)} di ${eur(limit)}`}>
      <div className="meter-track" role="meter" aria-valuemin={0} aria-valuemax={limit} aria-valuenow={used} aria-label={label}>
        <span className={`meter-fill${high ? " high" : ""}`} style={{ width: `${ratio * 100}%` }} />
      </div>
      <div className="meter-text">
        {pct(ratio)} del plafond{high && <strong> · quasi al limite</strong>}
      </div>
    </div>
  );
}

/**
 * Liquido contro investito: le due cifre grandi, la barra e sotto una legenda con ogni voce
 * (importo e quota del totale). I buoni postali stanno tra i soldi liquidi, con la loro quota scritta sotto,
 * e tengono il loro colore come nella composizione: il colore segue sempre la stessa voce in tutta l'app.
 */
export function SplitChart({ cash, etf, bonds }: { cash: number; etf: number; bonds: number }) {
  const c = Math.max(0, cash);
  const e = Math.max(0, etf);
  const b = Math.max(0, bonds);
  const liquid = c + b;
  const sum = liquid + e;
  if (sum <= 0) return null;
  const segs = [
    { key: "cash", value: c, slot: 1, label: "Conti", tag: "" },
    { key: "bfp", value: b, slot: 3, label: "Buoni postali", tag: BONDS_TAG },
    { key: "etf", value: e, slot: 2, label: "ETF e crypto", tag: "investito" },
  ].filter((s) => s.value > 0);
  return (
    <figure className="alloc" aria-label={`Liquido ${pct(liquid / sum)}, investito ${pct(e / sum)}`}>
      <div className="split-figures">
        <div className="split-fig">
          <span className="split-name">Liquido</span>
          <span className="split-pct">{pct(liquid / sum)}</span>
          <span className="split-amt">{eur(liquid)}</span>
          {b > 0 && <span className="split-tag flush">di cui <span className="split-in-bonds">{eur(b)}</span> in buoni</span>}
        </div>
        <div className="split-fig right">
          <span className="split-name">Investito</span>
          <span className="split-pct">{pct(e / sum)}</span>
          <span className="split-amt">{eur(e)}</span>
        </div>
      </div>
      <div className="split-bar" aria-hidden>
        {segs.map((s) => (
          <span key={s.key} className={`s${s.slot}`} style={{ flexGrow: s.value / sum }} title={`${s.label}: ${eur(s.value)} (${pct(s.value / sum)})`} />
        ))}
      </div>
      <figcaption className="alloc-legend">
        {segs.map((s) => (
          <div key={s.key} className="alloc-item">
            <span className={`swatch s${s.slot}`} aria-hidden />
            <span className="alloc-label">
              {s.label}
              {s.tag && <span className="split-tag">{s.tag}</span>}
            </span>
            <span className="alloc-pct">{pct(s.value / sum)}</span>
            <span className="alloc-value">{eur(s.value)}</span>
          </div>
        ))}
      </figcaption>
    </figure>
  );
}

export type FlowRow = { key: string; label: string; income: number; spending: number; invested: number };

/** Entrate, uscite e investito mese per mese: barre affiancate sulla stessa scala, importi scritti, tasso di risparmio (messo da parte / entrate) e quanto è cambiato il conto. */
export function FlowChart({ rows }: { rows: FlowRow[] }) {
  const max = Math.max(0, ...rows.flatMap((r) => [r.income, r.spending, r.invested]));
  if (max <= 0) return null;
  const series = [
    { k: "income", label: "Entrate", slot: 1 },
    { k: "spending", label: "Uscite", slot: 3 },
    { k: "invested", label: "Risparmio", slot: 2 },
  ] as const;
  const shown = series.filter((s) => rows.some((r) => r[s.k] > 0));
  return (
    <figure className="flows">
      <div className="flow-legend">
        {shown.map((s) => (
          <span key={s.k}><span className={`swatch s${s.slot}`} aria-hidden />{s.label}</span>
        ))}
      </div>
      {rows.map((r) => (
        <div key={r.key} className="flow-month">
          <div className="flow-label">
            <span className="flow-name">{r.label}</span>
            {(r.income > 0 || r.invested > 0) && (
              <span className="flow-rate" title="Risparmio = messo da parte; conto = entrate − uscite − risparmio">
                {r.income > 0 && r.invested <= r.income && <>risparmio {pct(r.invested / r.income)} · </>}
                <span className={r.income - r.spending - r.invested < 0 ? "neg" : undefined}>
                  conto {r.income - r.spending - r.invested >= 0 ? "+" : "−"}{eur(Math.abs(r.income - r.spending - r.invested))}
                </span>
              </span>
            )}
          </div>
          {shown.map((s) => (
            <div key={s.k} className="flow-row" title={`${s.label} ${r.label}: ${eur(r[s.k])}`}>
              <span className="flow-track">
                <span className={`flow-fill s${s.slot}`} style={{ width: `${r[s.k] > 0 ? Math.max(1.5, (r[s.k] / max) * 100) : 0}%` }} />
              </span>
              <span className="flow-value">{eur(r[s.k])}</span>
            </div>
          ))}
        </div>
      ))}
    </figure>
  );
}

export type SavingsRow = {
  key: string;
  label: string;
  saved: number; // messo da parte (per il mese in corso: finora)
  expected: number | null; // solo per il mese in corso: risparmio previsto a fine mese
  balance: number | null; // come è finito (o finirà) il conto: entrate − uscite − risparmio
};

/**
 * Risparmio mese per mese contro l'obiettivo: barra del messo da parte, tacca dell'obiettivo e, per
 * il mese in corso, la parte prevista più chiara. Sotto, se l'obiettivo è raggiunto e come è andato il conto.
 */
export function SavingsChart({ goal, rows }: { goal: number | null; rows: SavingsRow[] }) {
  const max = Math.max(goal ?? 0, ...rows.map((r) => Math.max(r.saved, r.expected ?? 0))) * 1.08;
  if (max <= 0) return <p className="chart-note" style={{ marginBottom: 0 }}>Nessun soldo messo da parte nei mesi letti.</p>;
  const e0 = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: "always" }).format(n);
  const w = (n: number) => `${Math.max(0, Math.min(100, (n / max) * 100))}%`;
  return (
    <figure className="goals savings" aria-label="Risparmio mese per mese">
      {rows.map((r) => {
        const end = r.expected ?? r.saved;
        const hit = goal !== null && goal > 0 && end >= goal;
        const missing = goal !== null && goal > 0 && !hit ? goal - end : null;
        return (
          <div key={r.key} className={`goal-row${hit ? " hit" : ""}${r.expected !== null ? " now" : ""}`}>
            <span className="goal-month">{r.label}</span>
            <span className="goal-track" title={`${r.label}: ${eur(r.saved)}${r.expected !== null ? `, previsti ${eur(r.expected)}` : ""}`}>
              {r.expected !== null && r.expected > r.saved && <span className="goal-ahead" style={{ width: w(r.expected) }} />}
              <span className="goal-fill" style={{ width: w(r.saved) }} />
              {goal !== null && goal > 0 && <span className="goal-mark" style={{ left: w(goal) }} aria-hidden />}
            </span>
            <span className="goal-value">{e0(r.saved)}</span>
            <span className="goal-state">
              {r.expected !== null ? <>in corso, previsti {e0(r.expected)} · </> : null}
              {hit ? <span className="ok-text">obiettivo raggiunto</span> : missing !== null ? `mancano ${e0(missing)}` : null}
              {r.balance !== null && (
                <>
                  {(hit || missing !== null) && " · "}
                  conto <span className={r.balance < 0 ? "neg-text" : undefined}>{r.balance > 0 ? "+" : r.balance < 0 ? "−" : ""}{e0(Math.abs(r.balance))}</span>
                </>
              )}
            </span>
          </div>
        );
      })}
    </figure>
  );
}
