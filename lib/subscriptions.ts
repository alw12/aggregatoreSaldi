/** Abbonamenti e spese fisse: le spese ricorrenti con costo annuo, storico dei prezzi e novità. Logica pura. */

import type { Movement } from "./flows";
import type { CatOpts, CategoryKey } from "./categories";
import { recurringSpending, type Recurring } from "./budget";
import { partyKey } from "./party";

export type Subscription = Recurring & {
  yearly: number;
  /** La tua quota dell’ultimo addebito: meno di `amount` se la spesa è divisa con altri, 0 se è fuori dai conti. */
  mine: number;
  /** Prezzo di prima e da quando costa quello di adesso (null se non è mai cambiato nei mesi letti). */
  previous: number | null;
  changedAt: string | null;
  /** Comparso da poco: la prima volta negli ultimi 60 giorni, con mesi letti da prima. */
  isNew: boolean;
};

export type SubscriptionSummary = {
  items: Subscription[];
  monthly: number;
  /** Come `monthly`, ma alla tua quota: è quello che contano Budget e report. */
  mineMonthly: number;
  yearly: number;
  byCategory: { key: CategoryKey; monthly: number; count: number }[];
  /** Aumenti degli ultimi 90 giorni. */
  raised: Subscription[];
};

const days = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * `adjusted`: gli stessi movimenti alla tua quota (`analysisMoves`). Si riconosce sull’addebito intero, che è quello
 * che non cambia di mese in mese; la quota si legge dall’ultimo addebito.
 */
export function subscriptions(moves: Movement[], today: string, cat: CatOpts = {}, adjusted: Movement[] = moves): SubscriptionSummary {
  const net = new Map(adjusted.map((m) => [m.id, m]));
  // Le rate hanno il loro piano in Debiti
  const rec = recurringSpending(moves, today, cat).filter((r) => r.category !== "rate");
  const firstData = moves.reduce((a, m) => (m.date < a ? m.date : a), today);
  const items = rec.map((r): Subscription => {
    // Gli addebiti alla stessa controparte con un importo vicino (lo stesso servizio, anche a prezzi diversi)
    const key = partyKey(r.party);
    const history = moves
      .filter((m) => m.kind === "out" && m.currency === "EUR" && m.amount < 0 && m.date <= r.last && partyKey(m.party) === key && -m.amount >= r.amount * 0.5 && -m.amount <= r.amount * 1.5)
      .sort((a, b) => a.date.localeCompare(b.date))
      .filter((m, i, all) => !(i > 0 && Math.abs(all[i - 1].amount - m.amount) < 0.005 && days(all[i - 1].date, m.date) <= 3));
    let previous: number | null = null;
    let changedAt: string | null = null;
    for (let i = history.length - 1; i > 0; i--) {
      if (Math.abs(-history[i - 1].amount - r.amount) > 0.005 && Math.abs(-history[i].amount - r.amount) <= 0.005) {
        previous = -history[i - 1].amount;
        changedAt = history[i].date;
        break;
      }
    }
    const since = history[0]?.date ?? r.first;
    const isNew = days(since, today) <= 60 && days(firstData, since) > 35;
    const charge = history.findLast((m) => m.date === r.last && Math.abs(-m.amount - r.amount) < 0.005);
    const counted = charge ? net.get(charge.id) : undefined;
    const mine = charge ? (counted?.kind === "out" ? r2(-counted.amount) : 0) : r.amount;
    return { ...r, mine, yearly: r2(r.amount * 12), previous, changedAt, isNew };
  });
  const byCategory = new Map<CategoryKey, { monthly: number; count: number }>();
  for (const s of items) {
    const c = byCategory.get(s.category) ?? { monthly: 0, count: 0 };
    byCategory.set(s.category, { monthly: c.monthly + s.amount, count: c.count + 1 });
  }
  const monthly = r2(items.reduce((s, x) => s + x.amount, 0));
  return {
    items,
    monthly,
    mineMonthly: r2(items.reduce((s, x) => s + x.mine, 0)),
    yearly: r2(monthly * 12),
    byCategory: [...byCategory.entries()].map(([key, v]) => ({ key, monthly: r2(v.monthly), count: v.count })).sort((a, b) => b.monthly - a.monthly),
    raised: items.filter((s) => s.previous !== null && s.previous < s.amount && s.changedAt && days(s.changedAt, today) <= 90),
  };
}
