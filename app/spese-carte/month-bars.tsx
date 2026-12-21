import type { CSSProperties } from "react";
import type { CardMonth } from "@/lib/card-spend";

const eur0 = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: "always" }).format(n);
const short = (ym: string) => new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("it-IT", { month: "short", timeZone: "UTC" }).replace(".", "");
const long = (ym: string) => new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("it-IT", { month: "long", year: "numeric", timeZone: "UTC" });

/** Speso mese per mese con una carta: colonne sulla stessa scala, il mese in corso in evidenza. */
export function MonthBars({ months, label }: { months: CardMonth[]; label: string }) {
  const max = Math.max(...months.map((m) => m.spent));
  if (max <= 0) return null;
  return (
    <figure className="mv-chart cs-bars" aria-label={label}>
      <div className="mv-cols">
        {months.map((m, i) => (
          <div
            key={m.key}
            className={`mv-col${i === months.length - 1 ? " is-last" : ""}`}
            title={`${long(m.key)}: ${m.spent > 0 ? eur0(m.spent) : "niente"}`}
            style={{ "--k": i } as CSSProperties}
          >
            <span className="mv-val">{m.spent > 0 ? eur0(m.spent) : "–"}</span>
            <span className="mv-track">
              <span className="mv-bar" style={{ height: `${m.spent > 0 ? Math.max(4, (m.spent / max) * 100) : 0}%` }} />
            </span>
            <span className="mv-lbl">{short(m.key)}</span>
          </div>
        ))}
      </div>
    </figure>
  );
}
