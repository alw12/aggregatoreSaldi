import type { CSSProperties } from "react";
import type { MealMonth } from "@/lib/meal-vouchers";

const eur0 = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(n);
const eur = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" }).format(n);
const short = (ym: string) => new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("it-IT", { month: "short", timeZone: "UTC" }).replace(".", "");
const long = (ym: string) => new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("it-IT", { month: "long", year: "numeric", timeZone: "UTC" });

/** Buoni pasto mese per mese: colonne sulla stessa scala, l'ultimo mese in evidenza, gennaio segna l'anno. */
export function MealChart({ months }: { months: MealMonth[] }) {
  const max = Math.max(...months.map((m) => m.total));
  if (max <= 0) return null;
  return (
    <figure className="mv-chart" aria-label="Buoni pasto mese per mese">
      <div className="mv-cols">
        {months.map((m, i) => {
          const pct = m.total > 0 ? Math.max(4, (m.total / max) * 100) : 0;
          const what = m.total > 0 ? `${m.count ? `${m.count} buoni, ` : ""}${eur(m.total)}` : "nessun buono";
          return (
            <div
              key={m.month}
              className={`mv-col${i === months.length - 1 ? " is-last" : ""}${m.month.endsWith("-01") && i > 0 ? " is-year" : ""}`}
              title={`${long(m.month)}: ${what}`}
              style={{ "--k": i } as CSSProperties}
            >
              <span className="mv-val">{m.total > 0 ? (m.count ?? eur0(m.total)) : "–"}</span>
              <span className="mv-track">
                <span className="mv-bar" style={{ height: `${pct}%` }} />
              </span>
              <span className="mv-lbl">
                {short(m.month)}
                {m.month.endsWith("-01") && <span className="mv-yr">{m.month.slice(0, 4)}</span>}
              </span>
            </div>
          );
        })}
      </div>
      {/* Gli importi in euro si leggono da soli; il numero di buoni no */}
      {months.some((m) => m.count !== null && m.total > 0) && <figcaption className="chart-note">Sopra ogni colonna il numero di buoni.</figcaption>}
    </figure>
  );
}
