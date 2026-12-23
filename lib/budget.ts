/** Budget, obiettivo di risparmio, previsione del mese e spese ricorrenti: logica pura (testata in budget.test.ts). */

import { flowDate, type Movement } from "./flows";
import { CATEGORIES, categorize, type CategoryKey, type CatOpts } from "./categories";
import { partyKey } from "./party";
import { CALENDAR, addMonths, daysInMonth, periodDay, periodDays, periodOf, periodStart, type PeriodCfg } from "./period";

export { addMonths, daysInMonth } from "./period";

export type BudgetSettings = {
  goal: number | null; // € da mettere da parte ogni mese
  limits: Partial<Record<CategoryKey, number>>; // tetto mensile per categoria
  startDay?: number | null; // giorno in cui comincia il mese dei conti (es. 27, lo stipendio); vuoto = il 1°
  startWeekend?: boolean | null; // se cade di sabato o domenica, il mese parte dal venerdì prima
  runwayAccount?: string | null; // conto su cui calcolare i mesi di autonomia (es. il conto emergenze); vuoto = tutta la liquidità
  glide?: Partial<Record<CategoryKey, { target: number; since: string }>>; // tetti che scendono un gradino al mese (limit-plan.ts)
  micro?: { count: number; max: number; days: number } | null; // soglie del rilevatore di micro-spese; vuoto = 4 sotto 15 € in 7 giorni
};

export const EMPTY_BUDGET: BudgetSettings = { goal: null, limits: {} };

const dayOf = (iso: string) => Number(iso.slice(8, 10));
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
/** Lo stesso giorno il mese dopo (il 31 diventa l'ultimo giorno del mese, se più corto). */
function nextMonthSameDay(iso: string): string {
  const ym = addMonths(iso.slice(0, 7), 1);
  return `${ym}-${String(Math.min(dayOf(iso), daysInMonth(ym))).padStart(2, "0")}`;
}

const counts = (m: Movement) => m.currency === "EUR" && m.kind !== "internal";

/**
 * Mesi interi letti, prima di quello in corso. Il primo mese è intero solo se i movimenti partono
 * dal suo primo giorno: le banche danno gli ultimi 90-120 giorni, quindi di solito inizia a metà.
 * Con `p` i mesi sono quelli dei conti (es. dal 27 al 26).
 */
export function completeMonths(moves: Movement[], currentMonth: string, p: PeriodCfg = CALENDAR): string[] {
  const dates = moves.filter(counts).map((m) => m.date);
  if (!dates.length) return [];
  const first = dates.reduce((a, b) => (a < b ? a : b));
  const firstKey = periodOf(first, p);
  let m = first === periodStart(firstKey, p) ? firstKey : addMonths(firstKey, 1);
  const out: string[] = [];
  while (m < currentMonth) {
    out.push(m);
    m = addMonths(m, 1);
  }
  return out;
}

export type Forecast = {
  month: string;
  daysLeft: number; // oggi compreso
  basis: number; // mesi interi usati per la stima (0 = non abbastanza dati)
  income: { sofar: number; expected: number };
  spending: { sofar: number; expected: number };
  invested: number; // messo da parte finora (broker, buoni, bonifici di accantonamento): non è una spesa
  saved: number; // risparmio previsto: messo da parte finora + quello che di solito arriva dopo oggi
  balance: number; // come finisce il conto: entrate previste − uscite previste − risparmio previsto
  planned: number; // spese programmate da oggi a fine mese, già dentro le uscite previste
};

/**
 * Come finisce il mese. Uscite: quelle fatte finora più quelle che negli ultimi mesi interi sono
 * arrivate dopo questo giorno del mese (affitto il 1°, carta il 15… contano al loro posto).
 * Entrate: almeno la media dei mesi interi, così lo stipendio non ancora arrivato conta.
 */
export function forecastMonth(moves: Movement[], today: string, p: PeriodCfg = CALENDAR, planned: { amount: number }[] = []): Forecast {
  const month = periodOf(today, p);
  const d = periodDay(today, p);
  const full = completeMonths(moves, month, p).slice(-3);
  // Nei mesi passati le spese una tantum non si ripetono: fuori dalla stima del resto del mese
  const sums = (ym: string, upTo: number, skipOneOff = false) => {
    let income = 0, spending = 0, invested = 0;
    for (const m of moves) {
      // Il bonifico a un tuo conto conta nel giorno in cui arriva
      const day = flowDate(m);
      if (!counts(m) || periodOf(day, p) !== ym || periodDay(day, p) > upTo || (skipOneOff && m.oneOff)) continue;
      if (m.kind === "in") income += m.amount;
      else if (m.kind === "invest") invested -= m.amount;
      else spending -= m.amount;
    }
    return { income, spending, invested };
  };
  const now = sums(month, d);
  const avg = (f: (ym: string) => number) => (full.length ? full.reduce((s, ym) => s + f(ym), 0) / full.length : 0);
  const avgIncome = avg((ym) => sums(ym, Infinity).income);
  const restSpending = avg((ym) => sums(ym, Infinity, true).spending - sums(ym, Math.min(d, periodDays(ym, p)), true).spending);
  // Come per le uscite: i soldi che di solito metti da parte dopo questo giorno del mese
  const restInvested = avg((ym) => sums(ym, Infinity).invested - sums(ym, Math.min(d, periodDays(ym, p))).invested);
  const income = { sofar: now.income, expected: Math.max(now.income, avgIncome) };
  // Le spese programmate (un regalo, il bollo) si aggiungono: nei mesi passati di solito non c'erano
  const plannedSum = planned.reduce((t, x) => t + x.amount, 0);
  const spending = { sofar: now.spending, expected: now.spending + Math.max(0, restSpending) + plannedSum };
  return {
    month,
    daysLeft: periodDays(month, p) - d + 1,
    basis: full.length,
    income,
    spending,
    invested: now.invested,
    saved: now.invested + Math.max(0, restInvested),
    balance: income.expected - spending.expected - (now.invested + Math.max(0, restInvested)),
    planned: plannedSum,
  };
}

export type Recurring = {
  key: string;
  party: string;
  amount: number; // ultimo importo, positivo
  category: CategoryKey;
  months: number; // quante volte è passata
  first: string;
  last: string;
  next: string; // prossimo addebito previsto
};

/**
 * Spese che tornano ogni mese: stessa controparte, importo simile (±10%, almeno 1 €), una volta al
 * mese a 20-40 giorni di distanza, almeno due mesi. Lo stesso addebito visto prima "in attesa" e poi
 * contabilizzato conta una volta; quelle ferme da più di 40 giorni non ci sono più.
 */
export function recurringSpending(moves: Movement[], today: string, cat: CatOpts = {}): Recurring[] {
  const groups = new Map<string, Movement[]>();
  for (const m of moves) {
    if (m.kind !== "out" || m.currency !== "EUR" || m.amount >= 0 || m.date > today) continue;
    const key = partyKey(m.party);
    if (!key) continue;
    groups.set(key, [...(groups.get(key) ?? []), m]);
  }
  const out: Recurring[] = [];
  for (const [key, list] of groups) {
    // Gruppi per importo simile: lo stesso bar con scontrini diversi non è un abbonamento
    const clusters: Movement[][] = [];
    for (const m of [...list].sort((a, b) => a.date.localeCompare(b.date))) {
      const c = clusters.find((c) => {
        const ref = -c[0].amount;
        return Math.abs(-m.amount - ref) <= Math.max(1, ref * 0.1);
      });
      if (c) c.push(m);
      else clusters.push([m]);
    }
    for (const c of clusters) {
      const seen: Movement[] = [];
      for (const m of c) {
        const prev = seen.at(-1);
        if (prev && daysBetween(prev.date, m.date) <= 3 && Math.abs(prev.amount - m.amount) < 0.005) continue;
        seen.push(m);
      }
      if (seen.length < 2) continue;
      const months = new Set(seen.map((m) => m.date.slice(0, 7)));
      if (months.size !== seen.length) continue;
      const gaps = seen.slice(1).map((m, i) => daysBetween(seen[i].date, m.date));
      if (gaps.some((g) => g < 20 || g > 40)) continue;
      const last = seen.at(-1)!;
      if (daysBetween(last.date, today) > 40) continue;
      out.push({
        key: `${key}:${Math.round(-last.amount)}`,
        party: last.party,
        amount: -last.amount,
        category: categorize(last, cat),
        months: seen.length,
        first: seen[0].date,
        last: last.date,
        next: nextMonthSameDay(last.date),
      });
    }
  }
  return out.sort((a, b) => b.amount - a.amount);
}

/** Ricorrenti attese da domani a fine mese e non ancora passate questo mese. */
export function recurringDue(rec: Recurring[], today: string, p: PeriodCfg = CALENDAR): Recurring[] {
  const month = periodOf(today, p);
  return rec.filter((r) => periodOf(r.last, p) !== month && r.next > today && periodOf(r.next, p) === month);
}

export type BudgetLine = {
  key: CategoryKey;
  label: string;
  color: number;
  limit: number;
  spent: number; // senza le spese una tantum: è quello che si confronta con il tetto
  oneOff: number; // spese una tantum del mese, mostrate a parte
  usual: number | null; // media dei mesi interi
  planned: number; // spese programmate da oggi a fine mese in questa categoria
};

/** Spesa per categoria del mese in corso fino a oggi (con `oneOff` solo le spese una tantum, altrimenti tutte le altre). */
export function spentThisMonth(moves: Movement[], today: string, cat: CatOpts = {}, p: PeriodCfg = CALENDAR, oneOff = false): Map<CategoryKey, number> {
  const month = periodOf(today, p);
  const map = new Map<CategoryKey, number>();
  for (const m of moves) {
    if (m.kind !== "out" || m.currency !== "EUR" || m.date > today || periodOf(m.date, p) !== month || !!m.oneOff !== oneOff) continue;
    const k = categorize(m, cat);
    map.set(k, (map.get(k) ?? 0) - m.amount);
  }
  return map;
}

/** Spesa media al mese per categoria, sugli ultimi tre mesi interi. */
export function usualByCategory(moves: Movement[], today: string, cat: CatOpts = {}, p: PeriodCfg = CALENDAR): Map<CategoryKey, number> {
  const full = new Set(completeMonths(moves, periodOf(today, p), p).slice(-3));
  const map = new Map<CategoryKey, number>();
  if (!full.size) return map;
  for (const m of moves) {
    if (m.kind !== "out" || m.currency !== "EUR" || m.oneOff || !full.has(periodOf(m.date, p))) continue;
    const k = categorize(m, cat);
    map.set(k, (map.get(k) ?? 0) - m.amount / full.size);
  }
  return map;
}

/** Categorie con un tetto: speso finora, tetto e spesa abituale. Dalla più vicina al limite. */
export function budgetLines(
  moves: Movement[],
  limits: BudgetSettings["limits"],
  today: string,
  cat: CatOpts = {},
  p: PeriodCfg = CALENDAR,
  planned: { amount: number; category: CategoryKey }[] = [],
): BudgetLine[] {
  const spent = spentThisMonth(moves, today, cat, p);
  const once = spentThisMonth(moves, today, cat, p, true);
  const usual = usualByCategory(moves, today, cat, p);
  return (Object.entries(limits) as [CategoryKey, number][])
    .filter(([key, limit]) => limit > 0 && key in CATEGORIES)
    .map(([key, limit]) => ({ key, ...CATEGORIES[key], limit, spent: spent.get(key) ?? 0, oneOff: once.get(key) ?? 0, usual: usual.has(key) ? usual.get(key)! : null, planned: planned.filter((x) => x.category === key).reduce((t, x) => t + x.amount, 0) }))
    .sort((a, b) => b.spent / b.limit - a.spent / a.limit);
}

export const BUDGET_WARN = 0.8;

export type GoalMonth = { month: string; saved: number; balance: number; reached: boolean };

/**
 * Risparmio dei mesi interi (quello messo da parte, come nel Report) e come è finito il conto
 * (entrate − uscite − risparmio). Senza obiettivo `reached` è sempre falso.
 */
export function goalHistory(moves: Movement[], goal: number | null, today: string, p: PeriodCfg = CALENDAR): GoalMonth[] {
  return completeMonths(moves, periodOf(today, p), p)
    .slice(-6)
    .map((month) => {
      let saved = 0, net = 0;
      for (const m of moves) {
        if (!counts(m) || periodOf(flowDate(m), p) !== month) continue;
        if (m.kind === "invest") saved -= m.amount;
        else net += m.amount;
      }
      return { month, saved, balance: net - saved, reached: goal !== null && goal > 0 && saved >= goal };
    });
}

export type Runway = { months: number; monthly: number; available: number; basis: number };

/**
 * Mesi di autonomia: per quanti mesi la liquidità (tolto quello che le carte addebiteranno) copre le
 * spese medie degli ultimi mesi interi, senza nessuna entrata. Contano tutte le uscite, rate comprese.
 */
export function runway(cash: number, owedSoon: number, moves: Movement[], today: string, p: PeriodCfg = CALENDAR): Runway | null {
  const full = new Set(completeMonths(moves, periodOf(today, p), p).slice(-3));
  if (!full.size) return null;
  let spent = 0;
  for (const m of moves) if (m.kind === "out" && m.currency === "EUR" && !m.oneOff && full.has(periodOf(m.date, p))) spent -= m.amount;
  const monthly = spent / full.size;
  if (monthly <= 0) return null;
  const available = cash - owedSoon;
  return { months: Math.max(0, available) / monthly, monthly, available, basis: full.size };
}

export { displayParty } from "./party";
