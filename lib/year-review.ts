/**
 * "Il tuo anno": entrate, uscite e risparmio dell'anno, mesi migliori e peggiori, categorie, posti, la
 * spesa più grande, abbonamenti e patrimonio, con il confronto con l'anno prima quando i dati ci sono.
 * Logica pura (testata in year-review.test.ts).
 */

import { flowDate, withSaved, type Movement } from "./flows";
import type { Snapshot } from "./history";
import { CATEGORIES, categorize, type CatOpts, type CategoryKey } from "./categories";
import { displayParty, partyKey } from "./party";
import type { MonthTotals } from "./report";
import { escapeHtml } from "./spend-notify";

export type YearReview = {
  year: string;
  /** L'anno in corso: i numeri arrivano a oggi. */
  partial: boolean;
  /** Primo e ultimo giorno considerati: `from` è dopo il 1° gennaio se Saldi non ha letto l'anno intero. */
  from: string;
  to: string;
  fullYear: boolean;
  totals: MonthTotals;
  /** Lo stesso tratto dell'anno prima, solo se Saldi l'ha letto tutto. */
  prev: MonthTotals | null;
  months: { month: string; income: number; spending: number; invested: number; saved: number; balance: number }[];
  bestMonth: { month: string; saved: number } | null;
  priciestMonth: { month: string; spending: number } | null;
  categories: { key: CategoryKey; label: string; color: number; total: number; share: number; count: number }[];
  top: { party: string; total: number; count: number }[];
  frequent: { party: string; count: number; total: number } | null;
  biggest: { party: string; date: string; amount: number; category: CategoryKey } | null;
  purchases: number;
  perDay: number;
  weekday: { name: string; total: number; share: number } | null;
  subscriptions: number; // speso in Abbonamenti nell'anno
  net: { start: number; end: number; delta: number; startDate: string; endDate: string } | null;
};

const WEEKDAYS = ["domenica", "lunedì", "martedì", "mercoledì", "giovedì", "venerdì", "sabato"];

const shiftDay = (iso: string, days: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000) + 1;
const counts = (m: Movement) => m.currency === "EUR" && m.kind !== "internal";
const isSpend = (m: Movement) => m.kind === "out" && m.currency === "EUR";

function totalsOf(moves: Movement[]): MonthTotals {
  let income = 0, spending = 0, invested = 0;
  for (const m of moves) {
    if (!counts(m)) continue;
    if (m.kind === "in") income += m.amount;
    else if (m.kind === "invest") invested -= m.amount;
    else spending -= m.amount;
  }
  return withSaved({ income, spending, invested });
}

/** Gli anni di cui ci sono movimenti, dal più recente. */
export function reviewYears(moves: Movement[]): string[] {
  return [...new Set(moves.map((m) => m.date.slice(0, 4)))].sort().reverse();
}

/** L'anno da mostrare all'inizio: quello in corso, ma nelle prime due settimane di gennaio quello appena finito. */
export function defaultYear(years: string[], today: string): string | null {
  const y = today.slice(0, 4);
  const last = String(Number(y) - 1);
  if (today.slice(5) < "01-15" && years.includes(last)) return last;
  return years.includes(y) ? y : (years[0] ?? null);
}

export function yearReview(moves: Movement[], year: string, today: string, cat: CatOpts = {}, history: Snapshot[] = []): YearReview | null {
  const partial = today.slice(0, 4) === year;
  const end = partial ? today : `${year}-12-31`;
  const inYear = moves.filter((m) => m.date.slice(0, 4) === year && m.date <= end);
  if (!inYear.length) return null;
  const oldest = moves.reduce((a, m) => (m.date < a ? m.date : a), end);
  const from = oldest > `${year}-01-01` ? oldest : `${year}-01-01`;
  const fullYear = from <= `${year}-01-07`;

  // Mesi del calendario dell'anno, dal primo con dati
  const byMonth = new Map<string, Movement[]>();
  for (const m of inYear) {
    // Il bonifico a un tuo conto conta nel mese in cui arriva
    const k = flowDate(m).slice(0, 7);
    byMonth.set(k, [...(byMonth.get(k) ?? []), m]);
  }
  const months = [...byMonth.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, list]) => {
      const t = totalsOf(list);
      return { month, income: t.income, spending: t.spending, invested: t.invested, saved: t.saved, balance: t.balance };
    });
  // Mesi interi: il primo se parziale e quello in corso non contano per "migliore" e "più caro"
  const whole = months.filter((m) => m.month > from.slice(0, 7) || from.endsWith("-01")).filter((m) => !(partial && m.month === today.slice(0, 7)));
  const pool = whole.length ? whole : months;
  const bestMonth = pool.length ? pool.reduce((a, b) => (b.saved > a.saved ? b : a)) : null;
  const priciestMonth = pool.length ? pool.reduce((a, b) => (b.spending > a.spending ? b : a)) : null;

  const spends = inYear.filter(isSpend);
  const totalSpent = spends.reduce((s, m) => s - m.amount, 0);
  const byCat = new Map<CategoryKey, { total: number; count: number }>();
  for (const m of spends) {
    const k = categorize(m, cat);
    const c = byCat.get(k) ?? { total: 0, count: 0 };
    byCat.set(k, { total: c.total - m.amount, count: c.count + 1 });
  }
  const categories = [...byCat.entries()]
    .map(([key, v]) => ({ key, ...CATEGORIES[key], total: v.total, count: v.count, share: totalSpent > 0 ? v.total / totalSpent : 0 }))
    .sort((a, b) => (a.key === "altro" ? 1 : b.key === "altro" ? -1 : b.total - a.total));

  const parties = new Map<string, { party: string; total: number; count: number }>();
  for (const m of spends) {
    const key = partyKey(m.party) || m.party.toLowerCase();
    const p = parties.get(key) ?? { party: displayParty(m.party), total: 0, count: 0 };
    p.total -= m.amount;
    p.count++;
    parties.set(key, p);
  }
  const partyList = [...parties.values()];
  const top = [...partyList].sort((a, b) => b.total - a.total).slice(0, 5);
  const frequent = partyList.length ? partyList.reduce((a, b) => (b.count > a.count || (b.count === a.count && b.total > a.total) ? b : a)) : null;
  const big = spends.reduce<Movement | null>((a, m) => (!a || m.amount < a.amount ? m : a), null);

  const byDay = new Array<number>(7).fill(0);
  for (const m of spends) byDay[new Date(`${m.date}T00:00:00Z`).getUTCDay()] -= m.amount;
  const wd = byDay.indexOf(Math.max(...byDay));

  // Lo stesso tratto dell'anno prima, se l'archivio arriva fino al suo inizio
  const prevFrom = `${Number(year) - 1}${from.slice(4)}`;
  const prevTo = `${Number(year) - 1}${end.slice(4)}`;
  const prev = oldest <= shiftDay(prevFrom, 3) ? totalsOf(moves.filter((m) => m.date >= prevFrom && m.date <= prevTo)) : null;

  const snaps = history.filter((s) => s.date.slice(0, 4) === year && s.date <= end);
  const net =
    snaps.length >= 2 ? { start: snaps[0].total, end: snaps.at(-1)!.total, delta: snaps.at(-1)!.total - snaps[0].total, startDate: snaps[0].date, endDate: snaps.at(-1)!.date } : null;

  return {
    year,
    partial,
    from,
    to: end,
    fullYear,
    totals: totalsOf(inYear),
    prev: prev && (prev.income > 0 || prev.spending > 0) ? prev : null,
    months,
    bestMonth: bestMonth && { month: bestMonth.month, saved: bestMonth.saved },
    priciestMonth: priciestMonth && { month: priciestMonth.month, spending: priciestMonth.spending },
    categories,
    top,
    frequent: frequent && frequent.count > 1 ? frequent : null,
    biggest: big ? { party: displayParty(big.party), date: big.date, amount: -big.amount, category: categorize(big, cat) } : null,
    purchases: spends.length,
    perDay: totalSpent / daysBetween(from, end),
    weekday: totalSpent > 0 ? { name: WEEKDAYS[wd], total: byDay[wd], share: byDay[wd] / totalSpent } : null,
    subscriptions: byCat.get("abbonamenti")?.total ?? 0,
    net,
  };
}

const eur0 = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: "always" }).format(n).replace(/ /g, " ");
const pct = (n: number) => `${Math.round(n * 100)}%`;
export const monthLong = (ym: string) => new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("it-IT", { month: "long", timeZone: "UTC" });
const dayShort = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("it-IT", { day: "numeric", month: "long", timeZone: "UTC" });
const signed = (n: number) => `${n >= 0 ? "+" : "−"}${eur0(Math.abs(n))}`;

/** Messaggio Telegram (HTML) con l'anno in poche righe. */
export function yearMessage(r: YearReview): string {
  const t = r.totals;
  const h = escapeHtml;
  const lines = [`🎆 <b>Il tuo ${r.year}${r.partial ? " (finora)" : ""}</b>`];
  if (!r.fullYear) lines.push(`<i>Dal ${dayShort(r.from)}: prima Saldi non aveva i movimenti.</i>`);
  lines.push(
    "",
    `💶 Entrate <b>${eur0(t.income)}</b>`,
    `🧾 Uscite <b>${eur0(t.spending)}</b>`,
    `🐷 Risparmiati <b>${eur0(t.saved)}</b>${t.rate !== null && t.saved > 0 ? ` (${pct(t.rate)} delle entrate)` : ""} · conto ${signed(t.balance)}`,
  );
  if (t.invested > 0) lines.push(`📈 Messi negli investimenti ${eur0(t.invested)}`);
  if (r.net) lines.push(`🏦 Patrimonio ${signed(r.net.delta)}, da ${eur0(r.net.start)} a ${eur0(r.net.end)}`);
  if (r.prev) lines.push("", `Rispetto al ${Number(r.year) - 1}: uscite ${signed(t.spending - r.prev.spending)}, risparmio ${signed(t.saved - r.prev.saved)}.`);
  lines.push("");
  if (r.bestMonth && r.bestMonth.saved > 0) lines.push(`🏆 Mese migliore: ${monthLong(r.bestMonth.month)}, ${eur0(r.bestMonth.saved)} risparmiati`);
  if (r.priciestMonth) lines.push(`💸 Mese più caro: ${monthLong(r.priciestMonth.month)}, ${eur0(r.priciestMonth.spending)} di uscite`);
  const topCat = r.categories.find((c) => c.key !== "altro");
  if (topCat) lines.push(`🥇 Categoria più cara: ${topCat.label}, ${eur0(topCat.total)} (${pct(topCat.share)})`);
  if (r.frequent) lines.push(`📍 Dove sei andato più spesso: ${h(r.frequent.party)}, ${r.frequent.count} volte`);
  if (r.biggest) lines.push(`🧨 Spesa più grande: ${eur0(r.biggest.amount)} a ${h(r.biggest.party)} il ${dayShort(r.biggest.date)}`);
  if (r.subscriptions > 0) lines.push(`🔁 Abbonamenti: ${eur0(r.subscriptions)}`);
  lines.push(`🛒 ${r.purchases} spese, ${eur0(r.perDay)} al giorno`);
  return lines.join("\n");
}
