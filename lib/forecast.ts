/**
 * Saldo previsto giorno per giorno nei prossimi 30 giorni: stipendio, spese fisse, addebiti delle carte,
 * scadenze scritte a mano e le spese di tutti i giorni (la media degli ultimi 90). Logica pura (testata in
 * forecast.test.ts); impostazioni e avviso su Telegram sono in forecast-store.ts.
 */

import type { Movement } from "./flows";
import type { CatOpts } from "./categories";
import { recurringSpending } from "./budget";
import { addMonthsKeepDay, nextOccurrence, type Deadline } from "./deadlines";
import { displayParty, partyKey } from "./party";
import { isSalary } from "./salary";

export type ForecastKind = "stipendio" | "fissa" | "carta" | "scadenza";
export type ForecastEvent = { date: string; label: string; amount: number; kind: ForecastKind };
export type ForecastDay = { date: string; balance: number; events: ForecastEvent[] };

export type BalanceForecast = {
  start: number;
  daily: number; // spese di tutti i giorni, al giorno
  days: ForecastDay[]; // da domani
  events: ForecastEvent[];
  low: { date: string; balance: number };
  end: number;
  /** Il primo giorno sotto la soglia, se c'è una soglia. */
  below: { date: string; balance: number } | null;
};

/** Impostazioni: quale conto seguire (null = tutta la liquidità) e sotto che cifra avvisare. */
export type ForecastSettings = { account: string | null; threshold: number | null };
export const NO_FORECAST_SETTINGS: ForecastSettings = { account: null, threshold: null };

/** Giorni di spese usati per la media di tutti i giorni. */
export const DAILY_WINDOW = 90;
/** Le spese più grandi di così sono una tantum: non entrano nella media di tutti i giorni. */
export const ONE_OFF = 300;

const shiftDay = (iso: string, days: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
const r2 = (n: number) => Math.round(n * 100) / 100;

export type ForecastInput = {
  start: number;
  today: string;
  moves: Movement[]; // già filtrati sul conto seguito, se ce n'è uno
  cards: { name: string; balance: number; nextCharge: string | null }[];
  manual: Deadline[];
  cat?: CatOpts;
  threshold?: number | null;
  horizon?: number;
};

/** Le date, da domani a `horizon` giorni, in cui cade un evento che si ripete ogni mese dal giorno `first`. */
function monthly(first: string, today: string, end: string): string[] {
  const out: string[] = [];
  const day = Number(first.slice(8, 10));
  for (let n = 0, d = first; d <= end && n < 24; n++, d = addMonthsKeepDay(first, n, day)) if (d > today) out.push(d);
  return out;
}

export function forecastBalance(input: ForecastInput): BalanceForecast {
  const { start, today, moves, cards, manual, cat = {}, threshold = null, horizon = 30 } = input;
  const end = shiftDay(today, horizon);
  const events: ForecastEvent[] = [];

  // Stipendio: l'ultimo, lo stesso giorno del mese dopo, con lo stesso importo
  const salary = moves.filter((m) => isSalary(m, moves)).sort((a, b) => b.date.localeCompare(a.date))[0];
  if (salary) {
    let first = addMonthsKeepDay(salary.date, 1);
    // In ritardo di qualche giorno: si aspetta per domani
    if (first <= today && daysBetween(first, today) <= 5) first = shiftDay(today, 1);
    for (const d of monthly(first, today, end)) events.push({ date: d, label: "Stipendio", amount: r2(salary.amount), kind: "stipendio" });
  }

  // Spese fisse (anche le rate dei prestiti): quelle in ritardo di pochi giorni domani, quelle ferme da più no
  const rec = recurringSpending(moves, today, cat);
  for (const r of rec) {
    let first = r.next;
    if (first <= today) {
      if (daysBetween(first, today) > 5) continue;
      first = shiftDay(today, 1);
    }
    for (const d of monthly(first, today, end)) events.push({ date: d, label: displayParty(r.party), amount: -r.amount, kind: "fissa" });
  }

  for (const c of cards) {
    if (!c.nextCharge || c.balance <= 0 || c.nextCharge <= today || c.nextCharge > end) continue;
    events.push({ date: c.nextCharge, label: `Addebito carta ${c.name}`, amount: -r2(c.balance), kind: "carta" });
  }

  for (const d of manual) {
    if (!d.amount) continue;
    const date = nextOccurrence(d, shiftDay(today, 1));
    if (date <= today || date > end) continue;
    events.push({ date, label: d.name, amount: -Math.abs(d.amount), kind: "scadenza" });
  }

  // Spese di tutti i giorni: uscite degli ultimi 90 giorni senza le fisse e senza le grandi una tantum
  const fixed = new Set(rec.map((r) => partyKey(r.party)));
  const from = shiftDay(today, -DAILY_WINDOW);
  const oldest = moves.reduce((a, m) => (m.date < a ? m.date : a), today);
  const span = Math.max(1, Math.min(DAILY_WINDOW, daysBetween(oldest > from ? oldest : from, today)));
  const variable = moves
    .filter((m) => m.kind === "out" && m.currency === "EUR" && m.date > from && m.date <= today && -m.amount < ONE_OFF && !fixed.has(partyKey(m.party)))
    .reduce((s, m) => s - m.amount, 0);
  const daily = r2(variable / span);

  events.sort((a, b) => a.date.localeCompare(b.date) || a.amount - b.amount);
  const days: ForecastDay[] = [];
  let balance = start;
  let low = { date: today, balance: start };
  let below: BalanceForecast["below"] = threshold !== null && start < threshold ? { date: today, balance: start } : null;
  for (let i = 1; i <= horizon; i++) {
    const date = shiftDay(today, i);
    const todays = events.filter((e) => e.date === date);
    balance = r2(balance - daily + todays.reduce((s, e) => s + e.amount, 0));
    days.push({ date, balance, events: todays });
    if (balance < low.balance) low = { date, balance };
    if (!below && threshold !== null && balance < threshold) below = { date, balance };
  }
  return { start, daily, days, events, low, end: balance, below };
}

const eur0 = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: "always" }).format(n).replace(/ /g, " ");
const dayLong = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const esc = (s: string) => s.replace(/[<>&]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" })[c]!);

/** Avviso Telegram (HTML): il conto scende sotto la soglia tra pochi giorni. */
export function lowBalanceMessage(f: BalanceForecast, threshold: number, account: string, today: string): string {
  const b = f.below!;
  const left = daysBetween(today, b.date);
  const lines = [
    `⚠️ <b>${esc(account)} sotto ${eur0(threshold)} ${left <= 0 ? "già oggi" : left === 1 ? "domani" : `tra ${left} giorni`}</b>`,
    `Previsto ${eur0(b.balance)} ${left <= 0 ? "" : `${dayLong(b.date)} `}(oggi ${eur0(f.start)}).`,
  ];
  const before = f.events.filter((e) => e.date <= b.date && e.amount < 0).sort((a, c) => a.amount - c.amount).slice(0, 4);
  if (before.length) lines.push("", "Prima di allora escono:", ...before.map((e) => `• ${esc(e.label)}: ${eur0(-e.amount)}, ${dayLong(e.date)}`));
  if (f.daily > 0) lines.push(`• spese di tutti i giorni: circa ${eur0(f.daily)} al giorno`);
  lines.push("", "Sposta qualcosa da un altro conto o rimanda una spesa non urgente.");
  return lines.join("\n");
}
