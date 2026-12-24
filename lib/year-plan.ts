/**
 * Tre conti sul futuro, dagli stessi impegni di Scadenze e Saldo previsto: quanto puoi spendere fino allo
 * stipendio, il fondo per le spese che tornano una volta l'anno e il piano dei prossimi 12 mesi.
 * Logica pura (testata in year-plan.test.ts).
 */

import { shift } from "./bank-days";
import { daysUntil, nextOccurrence, type Deadline, type DueItem } from "./deadlines";
import type { BalanceForecast } from "./forecast";
import { displayParty, partyKey } from "./party";

const r2 = (n: number) => Math.round(n * 100) / 100;
const MONTH = 365.25 / 12;

// ---------- fondo spese annuali ----------

export type FundItem = {
  name: string;
  amount: number;
  next: string;
  monthly: number; // quota al mese
  ready: number; // quanto dovrebbe esserci già oggi, per arrivarci senza strappi
};
export type YearFund = { items: FundItem[]; yearly: number; monthly: number; ready: number };

/** Le spese che tornano ogni anno (o più anni): quelle scritte in Scadenze e i premi annuali riconosciuti dai movimenti. */
export function yearFund(manual: Deadline[], recurring: { party: string; amount: number; next: string; every?: number }[], today: string): YearFund {
  const item = (name: string, amount: number, next: string, months: number): FundItem => {
    const left = Math.max(0, daysUntil(today, next)) / MONTH;
    return { name, amount, next, monthly: r2(amount / months), ready: r2(amount * Math.max(0, 1 - left / months)) };
  };
  const written = manual.filter((d) => d.repeat === "yearly" && d.amount);
  const names = new Set(written.map((d) => partyKey(d.name)));
  const items = [
    ...written.map((d) => item(d.name, Math.abs(d.amount!), nextOccurrence(d, today), 12 * (d.years ?? 1))),
    ...recurring.filter((r) => r.every === 12 && !names.has(partyKey(r.party))).map((r) => item(displayParty(r.party), r.amount, r.next, 12)),
  ].sort((a, b) => a.next.localeCompare(b.next));
  const monthly = r2(items.reduce((s, i) => s + i.monthly, 0));
  return { items, monthly, yearly: r2(monthly * 12), ready: r2(items.reduce((s, i) => s + i.ready, 0)) };
}

// ---------- quanto puoi spendere ----------

/** Con meno giorni di così il tanto al giorno inviterebbe a spendere tutto subito. */
const MIN_DAYS = 4;

export type Spendable = {
  amount: number; // quello che resta, negativo se gli impegni superano i soldi
  /** Quanto fa al giorno; null negli ultimi giorni prima dello stipendio, quando non vuol dire niente. */
  perDay: number | null;
  days: number;
  until: string; // il prossimo stipendio, o tra 30 giorni
  payday: boolean;
  cash: number;
  cards: number;
  /** Il conto delle emergenze; null se non è stato scelto (e quindi non è tolto). */
  emergency: number | null;
  commitments: number;
  fund: number;
};

/** La liquidità meno carte, emergenze, impegni prima dello stipendio e la parte già maturata delle spese annuali. */
export function spendable(x: { cash: number; cards: number; emergency: number | null; items: Pick<DueItem, "date" | "amount" | "source">[]; fund: YearFund; payDate: string | null; today: string }): Spendable {
  const until = x.payDate ? (x.payDate > x.today ? x.payDate : shift(x.today, 1)) : shift(x.today, 30);
  // Le carte sono già tolte con il loro saldo; i buoni che scadono sono soldi che entrano
  const commitments = r2(x.items.filter((i) => i.date < until && i.source !== "carta" && i.source !== "buono").reduce((s, i) => s + (i.amount ?? 0), 0));
  // Una spesa annuale che cade prima dello stipendio è già tra gli impegni
  const fund = r2(x.fund.items.filter((i) => i.next >= until).reduce((s, i) => s + i.ready, 0));
  const emergency = x.emergency === null ? null : Math.max(0, x.emergency);
  const amount = r2(x.cash - x.cards - (emergency ?? 0) - commitments - fund);
  const days = Math.max(1, daysUntil(x.today, until));
  return { amount, perDay: days < MIN_DAYS ? null : r2(Math.max(0, amount) / days), days, until, payday: !!x.payDate, cash: x.cash, cards: x.cards, emergency, commitments, fund };
}

// ---------- piano dei prossimi 12 mesi ----------

export type PlanMonth = {
  month: string; // YYYY-MM; il primo parte da oggi
  income: number;
  out: number; // spese fisse, carte, scadenze e spese di tutti i giorni
  saved: number; // messi da parte
  end: number;
  low: number;
  /** Cosa rende il mese diverso dagli altri: mensilità in più e scadenze scritte da te. */
  notes: string[];
};
export type YearPlan = { months: PlanMonth[]; tight: string[]; low: { date: string; balance: number }; end: number };

/** Giorni fino alla fine dell'undicesimo mese dopo questo: con quello in corso fanno 12. */
export function yearHorizon(today: string): number {
  const [y, m] = today.split("-").map(Number);
  return daysUntil(today, new Date(Date.UTC(y, m + 11, 0)).toISOString().slice(0, 10));
}

/** La previsione lunga raccolta mese per mese; `threshold` è la soglia sotto cui un mese è stretto (senza, lo zero). */
export function yearPlan(f: BalanceForecast, today: string, threshold: number | null): YearPlan {
  const months = new Map<string, PlanMonth>();
  if (!f.days.length || f.days[0].date.slice(0, 7) !== today.slice(0, 7)) months.set(today.slice(0, 7), { month: today.slice(0, 7), income: 0, out: 0, saved: 0, end: f.start, low: f.start, notes: [] });
  for (const day of f.days) {
    const key = day.date.slice(0, 7);
    const m = months.get(key) ?? { month: key, income: 0, out: 0, saved: 0, end: 0, low: Infinity, notes: [] };
    m.out += f.daily;
    for (const e of day.events) {
      if (e.amount > 0) m.income += e.amount;
      else if (e.kind === "risparmio") m.saved -= e.amount;
      else m.out -= e.amount;
      const note = e.kind === "stipendio" ? e.label.split(" e ")[1] : e.kind === "scadenza" ? e.label : undefined;
      if (note && !m.notes.includes(note)) m.notes.push(note);
    }
    m.end = day.balance;
    m.low = Math.min(m.low, day.balance);
    months.set(key, m);
  }
  const list = [...months.values()].map((m) => ({ ...m, income: r2(m.income), out: r2(m.out), saved: r2(m.saved) }));
  return { months: list, tight: list.filter((m) => m.low < (threshold ?? 0)).map((m) => m.month), low: f.low, end: f.end };
}
