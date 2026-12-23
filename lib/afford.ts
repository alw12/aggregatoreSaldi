/**
 * "Posso permettermelo?": cosa cambia comprando una cosa oggi. Prende la previsione del saldo già calcolata
 * e ci toglie il prezzo (tutto subito, o a rate mensili uguali senza interessi). Logica pura (testata in
 * afford.test.ts); i dati arrivano da afford-store.ts.
 */
import type { BalanceForecast } from "./forecast";
import { goalProgress, type Goal } from "./goals";
import { addMonthsKeepDay } from "./deadlines";

export type Purchase = { name: string; price: number; months: number };
export type Payment = { date: string; amount: number };

export const MAX_MONTHS = 60;
const r2 = (n: number) => Math.round(n * 100) / 100;
const eur0 = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: "always" }).format(n).replace(/\u00a0/g, " ");
const dayLong = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

/** Le rate da `from`: la prima quel giorno, poi ogni mese. L'ultima assorbe l'arrotondamento. */
export function payments(p: Purchase, from: string): Payment[] {
  const n = Math.max(1, Math.min(MAX_MONTHS, Math.round(p.months)));
  const each = r2(p.price / n);
  return Array.from({ length: n }, (_, i) => ({ date: addMonthsKeepDay(from, i), amount: i === n - 1 ? r2(p.price - each * (n - 1)) : each }));
}

export type AffordVerdict = "si" | "attenzione" | "aspetta" | "no";

export type AffordGoal = { name: string; before: string | null; after: string | null; delayMonths: number | null };

export type Affordability = {
  verdict: AffordVerdict;
  floor: number; // la soglia del conto, o zero
  first: number; // quello che esce oggi
  low: { before: { date: string; balance: number }; after: { date: string; balance: number } };
  end: { before: number; after: number };
  /** Il primo giorno in cui comprandolo non si scende più sotto la soglia (null se già oggi, o mai entro la previsione). */
  waitUntil: string | null;
  /** In quel giorno arriva lo stipendio. */
  waitIsPayday: boolean;
  /** Sotto la soglia ci si va comunque, anche senza comprare. */
  alreadyShort: boolean;
  budget: { label: string; limit: number; before: number; after: number } | null;
  goals: AffordGoal[];
  days: { date: string; before: number; after: number }[];
};

export type AffordInput = {
  purchase: Purchase;
  today: string;
  forecast: BalanceForecast;
  threshold: number | null;
  budget: { label: string; limit: number; spent: number } | null;
  goals: { goal: Goal; current: number }[];
  avgSaved: number | null;
};

const monthsApart = (a: string, b: string) => (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7));

export function affordability(input: AffordInput): Affordability {
  const { purchase, today, forecast: f, budget, goals, avgSaved } = input;
  const floor = input.threshold ?? 0;
  const series = [{ date: today, balance: f.start }, ...f.days];
  /** Il saldo giorno per giorno comprando il giorno `from`. */
  const buying = (from: string) => {
    const due = payments(purchase, from);
    return series.map((d) => ({ date: d.date, balance: r2(d.balance - due.filter((p) => p.date <= d.date).reduce((t, p) => t + p.amount, 0)) }));
  };
  const lowest = (days: { date: string; balance: number }[]) => days.reduce((a, d) => (d.balance < a.balance ? d : a));
  const now = buying(today);
  const before = lowest(series);
  const after = lowest(now);
  const first = payments(purchase, today)[0].amount;

  // Aspettando: dal giorno dell'acquisto in poi il saldo resta sopra la soglia
  const ok = (from: string) => lowest(buying(from).filter((d) => d.date >= from)).balance >= floor;
  const fits = ok(today);
  const wait = fits ? null : (series.slice(1).find((d) => ok(d.date))?.date ?? null);

  const newBudget = budget ? { label: budget.label, limit: budget.limit, before: r2(budget.spent), after: r2(budget.spent + first) } : null;
  const affected = goals.flatMap(({ goal, current }): AffordGoal[] => {
    const a = goalProgress(goal, current, avgSaved, today);
    if (a.reached && current - purchase.price >= goal.target) return [];
    const b = goalProgress(goal, current - purchase.price, avgSaved, today);
    return [{ name: goal.name, before: a.eta, after: b.eta, delayMonths: a.eta && b.eta ? monthsApart(a.eta, b.eta) : null }];
  });

  // Ci sta, ma lascia meno di una settimana di spese normali, o sfora il tetto della categoria
  const thin = after.balance - floor < f.daily * 7;
  const over = !!newBudget && newBudget.after > newBudget.limit;
  const verdict: AffordVerdict = !fits ? (wait ? "aspetta" : "no") : thin || over ? "attenzione" : "si";
  return {
    verdict,
    floor,
    first,
    low: { before: { date: before.date, balance: before.balance }, after },
    end: { before: f.end, after: now.at(-1)!.balance },
    waitUntil: wait,
    waitIsPayday: !!wait && f.events.some((e) => e.date === wait && e.kind === "stipendio"),
    alreadyShort: before.balance < floor,
    budget: newBudget,
    goals: affected,
    days: series.map((d, i) => ({ date: d.date, before: d.balance, after: now[i].balance })),
  };
}

export const VERDICT_TITLE: Record<AffordVerdict, string> = { si: "Sì, ci sta", attenzione: "Ci sta, ma stretto", aspetta: "Meglio aspettare", no: "Per ora no" };

/** Il perché, in una o due frasi. */
export function affordReason(a: Affordability): string {
  const under = a.floor > 0 ? `sotto la tua soglia di ${eur0(a.floor)}` : "sotto zero";
  if (a.verdict === "aspetta")
    return `Comprandolo oggi scendi a ${eur0(a.low.after.balance)} ${dayLong(a.low.after.date)}, ${under}. Da ${dayLong(a.waitUntil!)}${a.waitIsPayday ? ", quando arriva lo stipendio," : ""} ci sta.`;
  if (a.verdict === "no")
    return a.alreadyShort
      ? `Nei prossimi 30 giorni vai ${under} anche senza comprarlo: il minimo previsto è ${eur0(a.low.before.balance)}.`
      : `Scendi a ${eur0(a.low.after.balance)} ${dayLong(a.low.after.date)}, ${under}, e nei prossimi 30 giorni non c’è un giorno migliore.`;
  const over = a.budget && a.budget.after > a.budget.limit ? ` Però il tetto di ${a.budget.label} va a ${eur0(a.budget.after)} su ${eur0(a.budget.limit)}.` : "";
  return `Il punto più basso dei prossimi 30 giorni è ${eur0(a.low.after.balance)}, ${dayLong(a.low.after.date)}.${over}`;
}

/** "300 scarpe", "scarpe 300", "1200 telefono in 12 rate" → acquisto; null se manca un prezzo. */
export function parsePurchase(raw: string): Purchase | null {
  let s = raw.replace(/\s+/g, " ").trim();
  let months = 1;
  const rate = s.match(/\b(?:in\s+)?(\d{1,2})\s*(?:rate|mesi|volte)\b/i);
  if (rate) {
    months = Number(rate[1]);
    s = s.replace(rate[0], " ").replace(/\s+/g, " ").trim();
  }
  // "iphone 15 900" costa 900, "900 iphone 15" pure: vince chi ha la €, poi il numero in testa, poi l'ultimo
  const found = [...s.matchAll(/(€\s*)?(?<![\d\p{L}.,])(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)(?![\d\p{L}])(\s*(?:€|euro(?!\p{L})))?/giu)];
  const m = found.find((x) => x[1] || x[3]) ?? (found[0]?.index === 0 ? found[0] : found.at(-1));
  if (!m) return null;
  const n = m[2];
  const price = Number(/^\d{1,3}(\.\d{3})+/.test(n) ? n.replace(/\./g, "").replace(",", ".") : n.replace(",", "."));
  if (!(price > 0) || price > 1_000_000 || months < 1 || months > MAX_MONTHS) return null;
  const name = s.replace(m[0], " ").replace(/\s+/g, " ").trim().slice(0, 60);
  return { name: name || "Acquisto", price: r2(price), months };
}
