/**
 * Spese programmate: scadenze con importo e categoria (un regalo, un viaggio, il bollo). Entrano nella
 * previsione di fine mese e nel budget della loro categoria per il mese dei conti in cui cadono. Logica pura.
 */

import type { CategoryKey } from "./categories";
import { addMonthsKeepDay, nextOccurrence, type Deadline } from "./deadlines";
import { CALENDAR, periodEnd, periodOf, type PeriodCfg } from "./period";

export type Planned = { id: string; name: string; date: string; amount: number; category: CategoryKey };

/** È una spesa programmata: ha un importo e una categoria. */
export const isPlanned = (d: Deadline): d is Deadline & { category: CategoryKey; amount: number } => !!d.category && (d.amount ?? 0) > 0;

/** Le spese programmate da oggi (compreso) a fine del mese dei conti, con le ripetizioni. */
export function plannedInPeriod(deadlines: Deadline[], today: string, p: PeriodCfg = CALENDAR): Planned[] {
  const end = periodEnd(periodOf(today, p), p);
  const out: Planned[] = [];
  for (const d of deadlines) {
    if (!isPlanned(d)) continue;
    let date = nextOccurrence(d, today);
    for (let n = 0; date <= end && n < 40; n++) {
      if (date >= today) out.push({ id: d.id, name: d.name, date, amount: d.amount, category: d.category });
      if (d.repeat === "none") break;
      date = addMonthsKeepDay(date, d.repeat === "monthly" ? 1 : 12 * (d.years ?? 1), Number(d.date.slice(8, 10)));
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/** Somma per categoria. */
export function plannedByCategory(list: Planned[]): Map<CategoryKey, number> {
  const map = new Map<CategoryKey, number>();
  for (const x of list) map.set(x.category, (map.get(x.category) ?? 0) + x.amount);
  return map;
}
