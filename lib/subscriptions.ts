/** Abbonamenti e spese fisse: le spese ricorrenti con costo annuo, storico dei prezzi e novità. Logica pura. */

import type { Movement } from "./flows";
import type { CatOpts, CategoryKey } from "./categories";
import { monthlyOf, recurringSpending, type Recurring } from "./budget";
import { payeeKey } from "./party";

export type Subscription = Recurring & {
  yearly: number;
  /** Prezzo di prima e da quando costa quello di adesso (null se non è mai cambiato nei mesi letti). */
  previous: number | null;
  changedAt: string | null;
  /** Comparso da poco: la prima volta negli ultimi 60 giorni, con mesi letti da prima. */
  isNew: boolean;
};

export type SubscriptionSummary = {
  items: Subscription[];
  monthly: number;
  yearly: number;
  byCategory: { key: CategoryKey; monthly: number; count: number }[];
  /** Aumenti degli ultimi 90 giorni. */
  raised: Subscription[];
};

const days = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
const r2 = (n: number) => Math.round(n * 100) / 100;

export function subscriptions(moves: Movement[], today: string, cat: CatOpts = {}): SubscriptionSummary {
  // Le rate hanno il loro piano in Debiti
  const rec = recurringSpending(moves, today, cat).filter((r) => r.category !== "rate");
  const firstData = moves.reduce((a, m) => (m.date < a ? m.date : a), today);
  const items = rec.map((r): Subscription => {
    // Gli addebiti alla stessa controparte con un importo vicino (lo stesso servizio, anche a prezzi diversi)
    const key = r.key.slice(0, r.key.lastIndexOf(":"));
    const history = moves
      .filter((m) => m.kind === "out" && m.currency === "EUR" && m.amount < 0 && m.date <= r.last && payeeKey(m) === key && -m.amount >= r.amount * 0.5 && -m.amount <= r.amount * 1.5)
      .sort((a, b) => a.date.localeCompare(b.date))
      .filter((m, i, all) => !(i > 0 && Math.abs(all[i - 1].amount - m.amount) < 0.005 && days(all[i - 1].date, m.date) <= 3));
    let previous: number | null = null;
    let changedAt: string | null = null;
    for (let i = r.estimated ? 0 : history.length - 1; i > 0; i--) {
      if (Math.abs(-history[i - 1].amount - r.amount) > 0.005 && Math.abs(-history[i].amount - r.amount) <= 0.005) {
        previous = -history[i - 1].amount;
        changedAt = history[i].date;
        break;
      }
    }
    const since = history[0]?.date ?? r.first;
    const isNew = days(since, today) <= 60 && days(firstData, since) > 35;
    return { ...r, yearly: r2(monthlyOf(r) * 12), previous, changedAt, isNew };
  });
  const byCategory = new Map<CategoryKey, { monthly: number; count: number }>();
  for (const s of items) {
    const c = byCategory.get(s.category) ?? { monthly: 0, count: 0 };
    byCategory.set(s.category, { monthly: c.monthly + monthlyOf(s), count: c.count + 1 });
  }
  const monthly = r2(items.reduce((s, x) => s + monthlyOf(x), 0));
  return {
    items,
    monthly,
    yearly: r2(monthly * 12),
    byCategory: [...byCategory.entries()].map(([key, v]) => ({ key, monthly: r2(v.monthly), count: v.count })).sort((a, b) => b.monthly - a.monthly),
    raised: items.filter((s) => s.previous !== null && s.previous < s.amount && s.changedAt && days(s.changedAt, today) <= 90),
  };
}
