/** Report di un mese intero, confrontato con il mese prima: logica pura (testata in report.test.ts). */

import { flowDate, withSaved, type Movement } from "./flows";
import { CATEGORIES, categorize, type CatOpts, type CategoryKey } from "./categories";
import { completeMonths } from "./budget";
import { CALENDAR, addMonths, periodName, periodOf, type PeriodCfg } from "./period";
import { previousPeriod } from "./compare";
import { displayParty } from "./party";

/** `saved` è il messo da parte (= `invested`), `balance` quanto è salito o sceso il conto: vedi `withSaved`. */
export type MonthTotals = { income: number; spending: number; invested: number; saved: number; balance: number; rate: number | null; oneOff?: number };

/** `oneOff`: di cui spese una tantum (regali, viaggi…), mostrate a parte. */
export type CategoryRow = { key: CategoryKey; label: string; color: number; total: number; prev: number | null; count: number; oneOff?: number };

export type MonthReport = {
  month: string;
  /** Il mese in corso: i numeri sono fino a oggi e il confronto è con lo stesso tratto del mese prima. */
  partial: boolean;
  totals: MonthTotals;
  prev: MonthTotals | null; // null se il mese prima non è intero (o, per il mese in corso, non è stato letto tutto)
  prevLabel: string | null; // es. "rispetto a novembre", "rispetto a novembre fino al 7"
  categories: CategoryRow[]; // dalla più grande, Altro in fondo
  biggest: { party: string; date: string; amount: number; category: CategoryKey }[];
  goal: { amount: number; reached: boolean } | null;
};

const counts = (m: Movement) => m.currency === "EUR" && m.kind !== "internal";

/** Le somme dei movimenti che `keep` accetta (un mese dei conti, o un tratto di date). */
function totalsOf(moves: Movement[], keep: (m: Movement) => boolean): MonthTotals {
  let income = 0, spending = 0, invested = 0, oneOff = 0;
  for (const m of moves) {
    // Il bonifico a un tuo conto conta nel giorno in cui arriva
    if (!counts(m) || !keep(m.arrived ? { ...m, date: flowDate(m) } : m)) continue;
    if (m.kind === "in") income += m.amount;
    else if (m.kind === "invest") invested -= m.amount;
    else {
      spending -= m.amount;
      if (m.oneOff) oneOff -= m.amount;
    }
  }
  return { ...withSaved({ income, spending, invested }), ...(oneOff ? { oneOff } : {}) };
}

function byCategory(moves: Movement[], keep: (m: Movement) => boolean, cat: CatOpts) {
  const map = new Map<CategoryKey, { total: number; count: number; oneOff: number }>();
  for (const m of moves) {
    if (m.kind !== "out" || m.currency !== "EUR" || !keep(m)) continue;
    const k = categorize(m, cat);
    const cur = map.get(k) ?? { total: 0, count: 0, oneOff: 0 };
    cur.total -= m.amount;
    if (m.oneOff) cur.oneOff -= m.amount;
    cur.count++;
    map.set(k, cur);
  }
  return map;
}

/** Mesi interi di cui si può fare il report, dal più recente. */
export function reportMonths(moves: Movement[], today: string, p: PeriodCfg = CALENDAR): string[] {
  return completeMonths(moves, periodOf(today, p), p).reverse();
}

/**
 * Report di un mese dei conti. Per un mese passato il confronto è con il mese prima intero; per il
 * mese in corso i numeri arrivano a oggi e il confronto è con lo stesso tratto del mese prima.
 */
export function monthReport(moves: Movement[], month: string, today: string, cat: CatOpts = {}, goal: number | null = null, p: PeriodCfg = CALENDAR): MonthReport {
  const inMonth = (m: Movement) => periodOf(m.date, p) === month;
  const partial = month === periodOf(today, p);
  const prevMonth = addMonths(month, -1);
  // Con che cosa confrontare: il mese prima intero, o per il mese in corso lo stesso tratto
  let prevKeep: ((m: Movement) => boolean) | null = null;
  let prevLabel: string | null = null;
  if (partial) {
    const range = previousPeriod(month, today, moves, p);
    if (range) {
      prevKeep = (m) => m.date >= range.from && m.date <= range.to;
      prevLabel = range.label;
    }
  } else if (completeMonths(moves, periodOf(today, p), p).includes(prevMonth)) {
    prevKeep = (m) => periodOf(m.date, p) === prevMonth;
    prevLabel = `rispetto a ${periodName(prevMonth)}`;
  }
  const now = byCategory(moves, inMonth, cat);
  const before = prevKeep ? byCategory(moves, prevKeep, cat) : null;
  const categories = [...now.entries()]
    .map(([key, v]) => ({ key, ...CATEGORIES[key], total: v.total, count: v.count, prev: before ? (before.get(key)?.total ?? 0) : null, ...(v.oneOff ? { oneOff: v.oneOff } : {}) }))
    .sort((a, b) => (a.key === "altro" ? 1 : b.key === "altro" ? -1 : b.total - a.total));
  const biggest = moves
    .filter((m) => m.kind === "out" && m.currency === "EUR" && inMonth(m))
    .sort((a, b) => a.amount - b.amount)
    .slice(0, 5)
    .map((m) => ({ party: displayParty(m.party), date: m.date, amount: -m.amount, category: categorize(m, cat) }));
  const totals = totalsOf(moves, inMonth);
  return {
    month,
    partial,
    totals,
    prev: prevKeep ? totalsOf(moves, prevKeep) : null,
    prevLabel,
    categories,
    biggest,
    // L'obiettivo del Budget è su entrate − uscite (quanto ti avanza), come la previsione di fine mese
    goal: goal ? { amount: goal, reached: totals.income - totals.spending >= goal } : null,
  };
}

const eur0 = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: "always" }).format(n);
const signed0 = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${eur0(Math.abs(n))}`;
const monthLabel = periodName;

/** Testo della notifica del 1° del mese: tre numeri e le tre categorie più care. */
export function reportMessage(r: MonthReport): { title: string; body: string } {
  const t = r.totals;
  const top = r.categories.filter((c) => c.key !== "altro").slice(0, 3);
  const goal = r.goal ? (r.goal.reached ? " ✓ obiettivo" : ` (obiettivo ${eur0(r.goal.amount)})`) : "";
  return {
    title: `Report di ${monthLabel(r.month)}`,
    body:
      `Entrate ${eur0(t.income)}, uscite ${eur0(t.spending)}, risparmiati ${eur0(t.saved)}, conto ${signed0(t.balance)}${goal}.` +
      (top.length ? ` Di più: ${top.map((c) => `${c.label} ${eur0(c.total)}`).join(", ")}.` : ""),
  };
}
