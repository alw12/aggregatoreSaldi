/** Budget, obiettivo di risparmio, previsione del mese e spese ricorrenti: logica pura (testata in budget.test.ts). */

import { extraPayByPeriod } from "./extra-pay";
import { isSalary } from "./salary";
import { flowDate, type Movement } from "./flows";
import { CATEGORIES, categorize, type CategoryKey, type CatOpts } from "./categories";
import { partyKey, payeeKey, payeeName, payeeOf } from "./party";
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
 * Entrate: almeno la media dei mesi interi, così lo stipendio non ancora arrivato conta. Tredicesima e
 * quattordicesima restano fuori dalla media (e con loro il risparmio di quei mesi): si sommano allo stipendio solo
 * nel mese in cui arrivano, e se un anno fa c'erano si aspettano anche prima dell'accredito.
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
  const extra = extraPayByPeriod(moves.filter((m) => m.date <= today), p);
  const avgIncome = avg((ym) => sums(ym, Infinity).income - (extra.get(ym) ?? 0));
  const restSpending = avg((ym) => sums(ym, Infinity, true).spending - sums(ym, Math.min(d, periodDays(ym, p)), true).spending);
  // Come per le uscite: i soldi che di solito metti da parte dopo questo giorno del mese
  const plain = full.filter((ym) => !extra.has(ym));
  const usual = plain.length ? plain : full;
  const restInvested = usual.reduce((s, ym) => s + sums(ym, Infinity).invested - sums(ym, Math.min(d, periodDays(ym, p))).invested, 0) / (usual.length || 1);
  const extraNow = extra.get(month) ?? 0;
  const extraDue = extraNow || (extra.get(addMonths(month, -12)) ?? 0);
  const income = { sofar: now.income, expected: Math.max(now.income - extraNow, avgIncome) + extraDue };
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
  every?: number; // ogni quanti mesi, se non è ogni mese (bollette ogni due, premi annuali)
  estimated?: true; // l'importo cambia ogni volta (affitto con le utenze, bollette): `amount` è una stima
};

/** Quanto pesa al mese: un premio annuale per un dodicesimo. */
export const monthlyOf = (r: Pick<Recurring, "amount" | "every">) => r.amount / (r.every ?? 1);

const cents = (n: number) => Math.round(n * 100) / 100;
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
const monthsLater = (iso: string, n: number) => {
  let d = iso;
  for (let i = 0; i < n; i++) d = nextMonthSameDay(d);
  // Il giorno resta quello di partenza, se il mese lo ha
  return `${d.slice(0, 8)}${String(Math.min(dayOf(iso), daysInMonth(d.slice(0, 7)))).padStart(2, "0")}`;
};
const monthlyGap = (g: number) => g >= 20 && g <= 40;
/** Lo stesso addebito visto prima "in attesa" e poi contabilizzato conta una volta. */
const once = (list: Movement[]) => list.filter((m, i) => !(i > 0 && daysBetween(list[i - 1].date, m.date) <= 3 && Math.abs(list[i - 1].amount - m.amount) < 0.005));

/** Gruppi per importo simile: lo stesso bar con scontrini diversi non è un abbonamento. */
function byAmount(list: Movement[]): Movement[][] {
  const clusters: Movement[][] = [];
  for (const m of list) {
    const diff = (c: Movement[]) => Math.abs(m.amount - c.at(-1)!.amount);
    const fits = (c: Movement[]) => {
      const ref = -c.at(-1)!.amount;
      if (diff(c) <= Math.max(1, ref * 0.1)) return true;
      // Già visto ogni mese e passato di nuovo dopo un mese: è lo stesso, a un altro prezzo
      return c.length >= 2 && monthlyGap(daysBetween(c.at(-2)!.date, c.at(-1)!.date)) && monthlyGap(daysBetween(c.at(-1)!.date, m.date)) && diff(c) <= Math.max(2, ref * 0.3);
    };
    const c = clusters.filter(fits).sort((a, b) => diff(a) - diff(b))[0];
    if (c) c.push(m);
    else clusters.push([m]);
  }
  return clusters;
}

const YEARLY = /assicur|\brca?\b|bollo|abbonament|canone|quota/i;
const CADENCES = [
  { every: 2, from: 53, to: 70, min: 3 },
  { every: 3, from: 80, to: 100, min: 3 },
  { every: 6, from: 170, to: 195, min: 3 },
  { every: 12, from: 350, to: 380, min: 2 },
];

/** Bollette e premi che non partono ogni mese: ogni due, tre, sei o dodici mesi. */
function slowCadence(list: Movement[], today: string, category: CategoryKey): { every: number; amount: number; estimated: boolean } | null {
  if (list.length < 2) return null;
  const gaps = list.slice(1).map((m, i) => daysBetween(list[i].date, m.date));
  const c = CADENCES.find((x) => list.length >= x.min && gaps.every((g) => g >= x.from && g <= x.to));
  if (!c || daysBetween(list.at(-1)!.date, today) > c.to) return null;
  // Due acquisti a un anno di distanza nello stesso negozio non sono un premio annuale
  const bill = category === "casa" || category === "abbonamenti" || YEARLY.test(list.at(-1)!.party);
  if (!bill) return null;
  const amounts = list.map((m) => -m.amount);
  const mid = median(amounts), last = amounts.at(-1)!;
  if (amounts.some((a) => Math.abs(a - mid) > mid * 0.5)) return null;
  // Un premio annuale vale quanto l'ultimo; una bolletta che cambia ogni volta è una stima
  const steady = c.every === 12 || amounts.every((a) => Math.abs(a - last) <= Math.max(1, last * 0.1));
  return steady ? { every: c.every, amount: last, estimated: false } : { every: c.every, amount: cents(mid), estimated: true };
}

/**
 * Bonifici alla stessa persona ogni mese con importi diversi (l'affitto con le utenze): almeno tre mesi di
 * fila, ognuno entro la metà del solito. Quelli a pochi giorni l'uno dall'altro si sommano.
 */
function variableTransfer(list: Movement[], today: string): { amount: number; seen: Movement[] } | null {
  const months: { main: Movement; total: number }[] = [];
  for (const m of list) {
    const g = months.at(-1);
    if (g && daysBetween(g.main.date, m.date) <= 12) {
      g.total -= m.amount;
      if (m.amount < g.main.amount) g.main = m;
    } else months.push({ main: m, total: -m.amount });
  }
  if (months.length < 3 || daysBetween(months.at(-1)!.main.date, today) > 40) return null;
  if (months.slice(1).some((x, i) => !monthlyGap(daysBetween(months[i].main.date, x.main.date)))) return null;
  const mid = median(months.map((x) => x.total));
  if (months.some((x) => Math.abs(x.total - mid) > mid * 0.5)) return null;
  return { amount: cents(mid), seen: months.map((x) => x.main) };
}

/**
 * Le spese che tornano, l'elenco unico per Scadenze, previsione del saldo, Budget, Abbonamenti e Telegram:
 * stessa controparte e importo simile una volta al mese (20-40 giorni), almeno due mesi; un aumento fino al
 * 30% resta lo stesso addebito; bollette e premi ogni 2, 3, 6 o 12 mesi; bonifici mensili alla stessa persona
 * con importi diversi, come stima. Fuori quelle ferme e quelle chiuse a mano (`cat.closed`).
 */
export function recurringSpending(moves: Movement[], today: string, cat: CatOpts = {}): Recurring[] {
  const groups = new Map<string, Movement[]>();
  for (const m of moves) {
    if (m.kind !== "out" || m.currency !== "EUR" || m.amount >= 0 || m.date > today) continue;
    const key = payeeKey(m);
    if (!key) continue;
    groups.set(key, [...(groups.get(key) ?? []), m]);
  }
  const out: Recurring[] = [];
  const add = (key: string, seen: Movement[], amount: number, extra: Partial<Recurring> = {}) => {
    const last = seen.at(-1)!;
    const id = `${key}:${Math.round(amount)}`;
    const closed = cat.closed?.[id] ?? cat.closed?.[key] ?? cat.closed?.[partyKey(last.party)];
    if (closed && last.date <= closed) return;
    out.push({ key: id, party: last.party, amount, category: categorize(last, cat), months: seen.length, first: seen[0].date, last: last.date, next: monthsLater(last.date, extra.every ?? 1), ...extra });
  };
  for (const [key, list] of groups) {
    const sorted = [...list].sort((a, b) => a.date.localeCompare(b.date));
    let found = 0;
    for (const c of byAmount(sorted)) {
      const seen = once(c);
      if (seen.length < 2 || !regular(seen)) continue;
      const last = seen.at(-1)!;
      if (daysBetween(last.date, today) > 40) continue;
      add(key, seen, -last.amount);
      found++;
    }
    if (found) continue;
    const uniq = once(sorted), last = uniq.at(-1)!;
    const slow = slowCadence(uniq, today, categorize(last, cat));
    if (slow) add(key, uniq, slow.amount, { every: slow.every, ...(slow.estimated ? { estimated: true as const } : {}) });
    else if (uniq.every((m) => payeeOf(m))) {
      const v = variableTransfer(uniq, today);
      if (v) add(key, v.seen, v.amount, { party: payeeName(last), estimated: true, category: majority(v.seen.map((m) => categorize(m, cat))) });
    }
  }
  return out.sort((a, b) => b.amount - a.amount);
}

/** Una volta al mese, a 20-40 giorni di distanza. */
const regular = (seen: Movement[]) =>
  new Set(seen.map((m) => m.date.slice(0, 7))).size === seen.length && seen.slice(1).every((m, i) => monthlyGap(daysBetween(seen[i].date, m.date)));

/** La categoria che torna più spesso; "altro" solo se non c'è di meglio (una causale può non dire "affitto"). */
function majority(keys: CategoryKey[]): CategoryKey {
  const count = new Map<CategoryKey, number>();
  for (const k of keys) if (k !== "altro") count.set(k, (count.get(k) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "altro";
}

/**
 * I soldi messi da parte ogni mese con lo stesso importo: piano di accumulo, bonifico al conto deposito.
 * Contano gli ultimi addebiti regolari: il primo di un piano spesso arriva fuori giorno. Se nel frattempo hai
 * già messo da parte di più nello stesso posto, il prossimo è quello del mese dopo.
 */
export function recurringSaving(moves: Movement[], today: string): Recurring[] {
  const list = moves.filter((m) => m.kind === "invest" && m.currency === "EUR" && m.amount < 0 && m.date <= today).sort((a, b) => a.date.localeCompare(b.date));
  const groups = new Map<string, Movement[]>();
  for (const m of list) {
    const key = payeeKey(m) + (payeeOf(m) ? "@" : "");
    groups.set(key, [...(groups.get(key) ?? []), m]);
  }
  const out: Recurring[] = [];
  for (const [key, group] of groups) {
    for (const c of byAmount(group)) {
      const all = once(c);
      let i = all.length - 1;
      while (i > 0 && regular(all.slice(i - 1))) i--;
      const seen = all.slice(i), last = seen.at(-1)!;
      if (seen.length < 2 || daysBetween(last.date, today) > 40) continue;
      let next = nextMonthSameDay(last.date);
      if (group.some((m) => m.amount < last.amount && daysBetween(last.date, m.date) >= 15)) next = monthsLater(last.date, 2);
      out.push({ key: `${key}:${Math.round(-last.amount)}`, party: payeeOf(last) ? payeeName(last) : last.party, amount: -last.amount, category: "altro", months: seen.length, first: seen[0].date, last: last.date, next });
    }
  }
  return out.sort((a, b) => b.amount - a.amount);
}

/** Le entrate che tornano ogni mese con lo stesso importo, oltre allo stipendio: almeno tre volte, per non scambiare due rimborsi per una rendita. */
export function recurringIncome(moves: Movement[], today: string): Recurring[] {
  const other = moves.filter((m) => m.kind === "in" && m.amount > 0 && !m.info?.pending && !isSalary(m, moves));
  return recurringSaving(other.map((m) => ({ ...m, kind: "invest" as const, amount: -m.amount })), today).filter((r) => r.months >= 3);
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
