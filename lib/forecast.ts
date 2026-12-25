/**
 * Saldo previsto giorno per giorno nei prossimi 30 giorni: stipendio, spese fisse, soldi messi da parte,
 * addebiti delle carte, scadenze scritte a mano e le spese di tutti i giorni (la media degli ultimi 90).
 * Logica pura (testata in forecast.test.ts); impostazioni e avviso su Telegram sono in forecast-store.ts.
 *
 * Come si stima:
 * - lo stipendio arriva il giorno del mese abituale, anticipato al giorno lavorativo prima se cade di
 *   sabato, domenica o festivo; l'importo è quello del cedolino più recente o, senza cedolini, la mediana
 *   degli ultimi mesi (così la tredicesima di dicembre non gonfia gennaio). Nei mesi in cui l'anno prima
 *   è arrivata una mensilità in più (tredicesima, quattordicesima) la si aspetta di nuovo;
 * - i versamenti fissi verso broker, buoni e salvadanai sono "messi da parte": tolgono liquidità ma
 *   restano tuoi, e non entrano nella media delle spese di tutti i giorni;
 * - l'addebito mensile della carta di credito c'è una volta sola: quello sul conto non entra nella media;
 * - una scadenza scritta a mano che è già una spesa fissa riconosciuta non si conta due volte;
 * - accanto al saldo previsto c'è una forbice: come finirebbe con una settimana di spese tranquilla o
 *   pesante (il 25° e il 75° percentile delle settimane degli ultimi 90 giorni).
 */

import { extraPays } from "./extra-pay";
import type { Movement } from "./flows";
import type { CatOpts } from "./categories";
import { recurringIncome, recurringSaving, recurringSpending } from "./budget";
import { addMonthsKeepDay, nextOccurrence, stepMonths, type Deadline } from "./deadlines";
import { addMonth, businessDay, dayOf, nextPayment } from "./next-pay";
import { displayParty, partyKey, payeeKey } from "./party";
import { isSalary } from "./salary";

export type ForecastKind = "stipendio" | "entrata" | "fissa" | "risparmio" | "carta" | "scadenza";
export type ForecastEvent = { date: string; label: string; amount: number; kind: ForecastKind };
export type ForecastDay = { date: string; balance: number; events: ForecastEvent[] };

export type BalanceForecast = {
  start: number;
  daily: number; // spese di tutti i giorni, al giorno
  days: ForecastDay[]; // da domani
  events: ForecastEvent[];
  low: { date: string; balance: number };
  end: number;
  /** Forbice del saldo finale: con spese di tutti i giorni leggere o pesanti (null con meno di 4 settimane di dati). */
  range: { low: number; high: number } | null;
  /** Come è stato stimato lo stipendio: importo abituale, giorno del mese e da dove viene l'importo. */
  salary: { amount: number; day: number; from: "cedolino" | "mediana" } | null;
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

/** Il saldo della carta di credito addebitato sul conto: c'è già come evento "carta", non è una spesa di tutti i giorni. */
export const CARD_BILL = /nexi|american express|\bamex\b|carta di credito|estratto conto carta|saldo carta|addebito carta|cartasi|diners|\bcarta\s+(visa|mastercard)\b/i;

const shiftDay = (iso: string, days: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
const r2 = (n: number) => Math.round(n * 100) / 100;
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
const quantile = (xs: number[], q: number) => {
  const s = [...xs].sort((a, b) => a - b);
  const i = (s.length - 1) * q;
  return s[Math.floor(i)] + (s[Math.ceil(i)] - s[Math.floor(i)]) * (i - Math.floor(i));
};

/** Il conto principale: dove arriva lo stipendio o, senza, quello da cui escono più spese negli ultimi 90 giorni. */
export function mainAccount(moves: Movement[], today: string): string | null {
  const pay = moves.filter((m) => m.date <= today && isSalary(m, moves)).reduce<Movement | null>((a, m) => (!a || m.date > a.date ? m : a), null);
  if (pay) return pay.account;
  const from = shiftDay(today, -DAILY_WINDOW);
  const count = new Map<string, number>();
  for (const m of moves) if (m.kind === "out" && m.date > from && !m.manual) count.set(m.account, (count.get(m.account) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

/**
 * Carte e scadenze che pesano su un conto solo: ognuna sul conto da cui è partita l'ultima volta, altrimenti sul
 * conto principale. Senza, ogni conto pagherebbe tutte le carte. Se non si capisce niente restano su ogni conto.
 */
export function chargesOn<C extends { name: string }, D extends { name: string }>(account: string, moves: Movement[], cards: C[], manual: D[], today: string): { cards: C[]; manual: D[] } {
  const main = mainAccount(moves, today);
  const last = (test: (m: Movement) => boolean) => moves.filter((m) => m.amount < 0 && test(m)).reduce<Movement | null>((a, m) => (!a || m.date > a.date ? m : a), null)?.account;
  const here = (paidFrom: string | undefined) => (paidFrom ?? main ?? account) === account;
  return {
    cards: cards.filter((c) => here((c.name.length >= 4 ? last((m) => m.party.toLowerCase().includes(c.name.toLowerCase())) : undefined) ?? last((m) => CARD_BILL.test(m.party)))),
    manual: manual.filter((d) => here(last((m) => partyKey(m.party) === partyKey(d.name)))),
  };
}

export type ForecastInput = {
  start: number;
  today: string;
  /** Già filtrati sul conto seguito; i soldi messi da parte restano con kind "invest". */
  moves: Movement[];
  cards: { name: string; balance: number; nextCharge: string | null }[];
  manual: Deadline[];
  cat?: CatOpts;
  threshold?: number | null;
  horizon?: number;
  /** Netto dell'ultimo cedolino normale (senza mensilità aggiuntive), se ci sono cedolini. */
  salaryNet?: number | null;
  /** Quante rate restano ai prestiti: dopo, la spesa fissa con quell'importo finisce. */
  limits?: { amount: number; times: number }[];
};

/** Le date, da domani a `horizon` giorni, in cui cade un evento che si ripete ogni mese dal giorno `first`. */
function monthly(first: string, today: string, end: string, every = 1, day = Number(first.slice(8, 10))): string[] {
  const out: string[] = [];
  for (let n = 0, d = first; d <= end && n < 24; n++, d = addMonthsKeepDay(first, n * every, day)) if (d > today) out.push(d);
  return out;
}

/**
 * Lo stipendio dei prossimi giorni: giorno abituale spostato sul giorno lavorativo prima, importo dal
 * cedolino o mediana dei mesi recenti, più la mensilità aggiuntiva se l'anno prima, nello stesso mese, c'era.
 */
function salaryEvents(moves: Movement[], today: string, end: string, net: number | null): { events: ForecastEvent[]; info: BalanceForecast["salary"] } {
  const since = shiftDay(today, -190);
  const pays = moves.filter((m) => m.date <= today && !m.info?.pending && isSalary(m, moves));
  // Le mensilità in più già arrivate: non spostano la data dello stipendio e non si aspettano una seconda volta
  const extras = extraPays(moves.filter((m) => m.date <= today));
  const extraIds = new Set(extras.map((m) => m.id));
  const recent = pays.filter((m) => m.date >= since && !extraIds.has(m.id));
  if (!recent.length) return { events: [], info: null };
  const byMonth = new Map<string, number>();
  for (const m of pays) byMonth.set(m.date.slice(0, 7), (byMonth.get(m.date.slice(0, 7)) ?? 0) + m.amount);
  const lastMonths = [...byMonth.keys()].sort().slice(-4).map((k) => byMonth.get(k)!);
  const usual = r2(net && net > 0 ? net : median(lastMonths));
  const next = nextPayment(recent.map((m) => m.date), today, -1);
  if (!next) return { events: [], info: { amount: usual, day: Number(recent.at(-1)!.date.slice(8, 10)), from: net ? "cedolino" : "mediana" } };
  const events: ForecastEvent[] = [];
  // In ritardo di qualche giorno: si aspetta per domani
  let date = next.date <= today ? (daysBetween(next.date, today) <= 5 ? shiftDay(today, 1) : null) : next.date;
  for (let k = 1; date && date <= end && k < 24; k++) {
    if (date > today) {
      const ym = date.slice(0, 7);
      const lastYear = byMonth.get(addMonth(ym, -12)) ?? 0;
      const arrived = extras.some((m) => m.date.slice(0, 7) === ym);
      const extra = !arrived && lastYear > usual * 1.3 ? r2(lastYear - usual) : 0;
      const m = Number(ym.slice(5));
      const name = m === 12 ? "tredicesima" : m >= 6 && m <= 7 ? "quattordicesima" : "mensilità in più";
      events.push({ date, label: extra ? `Stipendio e ${name}` : "Stipendio", amount: r2(usual + extra), kind: "stipendio" });
    }
    date = businessDay(dayOf(addMonth(next.date.slice(0, 7), k), next.day), -1);
  }
  return { events, info: { amount: usual, day: next.day, from: net ? "cedolino" : "mediana" } };
}

export function forecastBalance(input: ForecastInput): BalanceForecast {
  const { start, today, cards, manual, cat = {}, threshold = null, horizon = 30, salaryNet = null, limits = [] } = input;
  const end = shiftDay(today, horizon);
  const events: ForecastEvent[] = [];
  // I soldi messi da parte escono dal saldo come una spesa, ma li si riconosce per tenerli a parte
  const saving = new Set(input.moves.filter((m) => m.kind === "invest" && m.amount < 0).map((m) => partyKey(m.party)));
  const moves = input.moves.map((m) => (m.kind === "invest" ? { ...m, kind: m.amount < 0 ? ("out" as const) : ("in" as const) } : m));
  const cardBill = (m: Movement) => cards.length > 0 && (CARD_BILL.test(m.party) || cards.some((c) => c.name.length >= 4 && m.party.toLowerCase().includes(c.name.toLowerCase())));

  const salary = salaryEvents(moves, today, end, salaryNet);
  events.push(...salary.events);

  // Spese fisse (anche le rate dei prestiti) e versamenti fissi: quelle in ritardo di pochi giorni domani, quelle ferme da più no
  // (lo stesso elenco di Scadenze e Budget)
  const put = recurringSaving(input.moves, today);
  const rec = [...recurringSpending(input.moves.filter((m) => !cardBill(m)), today, cat), ...put];
  for (const r of rec) {
    let first = r.next;
    if (first <= today) {
      if (daysBetween(first, today) > 5) continue;
      first = shiftDay(today, 1);
    }
    const kind: ForecastKind = put.includes(r) ? "risparmio" : "fissa";
    const label = kind === "risparmio" ? `Messo da parte: ${displayParty(r.party)}` : `${displayParty(r.party)}${r.estimated ? " (stima)" : ""}`;
    const times = r.category === "rate" ? limits.find((l) => Math.abs(l.amount - r.amount) <= l.amount * 0.1)?.times : undefined;
    for (const d of monthly(first, today, end, r.every).slice(0, times)) events.push({ date: d, label, amount: -r.amount, kind });
  }

  for (const r of recurringIncome(moves, today)) {
    if (r.next <= today) continue;
    for (const d of monthly(r.next, today, end)) events.push({ date: d, label: displayParty(r.party), amount: r.amount, kind: "entrata" });
  }

  for (const c of cards) {
    if (!c.nextCharge || c.balance <= 0 || c.nextCharge <= today || c.nextCharge > end) continue;
    events.push({ date: c.nextCharge, label: `Addebito carta ${c.name}`, amount: -r2(c.balance), kind: "carta" });
  }

  // Le scadenze con importo, salvo quelle che sono già una spesa fissa riconosciuta (stesso nome)
  const fixedNames = new Set(rec.map((r) => partyKey(r.party)));
  for (const d of manual) {
    if (!d.amount || fixedNames.has(partyKey(d.name))) continue;
    const first = nextOccurrence(d, shiftDay(today, 1));
    if (first <= today) continue;
    const dates = d.repeat === "none" ? [first] : monthly(first, today, end, stepMonths(d), Number(d.date.slice(8, 10)));
    for (const date of dates) if (date <= end) events.push({ date, label: d.name, amount: -Math.abs(d.amount), kind: "scadenza" });
  }

  // Spese di tutti i giorni: uscite degli ultimi 90 giorni senza fisse, messi da parte, saldo carta e grandi una tantum
  const fixed = new Set(rec.flatMap((r) => [partyKey(r.party), r.key.slice(0, r.key.lastIndexOf(":"))]));
  const from = shiftDay(today, -DAILY_WINDOW);
  const oldest = moves.reduce((a, m) => (m.date < a ? m.date : a), today);
  const first = oldest > from ? oldest : from;
  const span = Math.max(1, Math.min(DAILY_WINDOW, daysBetween(first, today)));
  const everyday = moves.filter(
    (m) => m.kind === "out" && m.currency === "EUR" && m.date > from && m.date <= today && -m.amount < ONE_OFF && !fixed.has(partyKey(m.party)) && !fixed.has(payeeKey(m)) && !saving.has(partyKey(m.party)) && !cardBill(m),
  );
  const daily = r2(everyday.reduce((s, m) => s - m.amount, 0) / span);
  // Settimane intere dei dati: quanto si è speso in ognuna, per la forbice
  const weeks = Math.floor(span / 7);
  let spread: { light: number; heavy: number } | null = null;
  if (weeks >= 4) {
    const totals = Array.from({ length: weeks }, () => 0);
    for (const m of everyday) {
      const w = Math.floor(daysBetween(m.date, today) / 7);
      if (w < weeks) totals[w] -= m.amount;
    }
    spread = { light: quantile(totals, 0.25) / 7, heavy: quantile(totals, 0.75) / 7 };
  }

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
  const range = spread ? { low: r2(balance - Math.max(0, spread.heavy - daily) * horizon), high: r2(balance + Math.max(0, daily - spread.light) * horizon) } : null;
  return { start, daily, days, events, low, end: balance, range, salary: salary.info, below };
}

const eur0 = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: "always" }).format(n).replace(/ /g, " ");
const dayLong = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const esc = (s: string) => s.replace(/[<>&]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" })[c]!);

/** Avviso Telegram (HTML): il conto scende sotto la soglia tra pochi giorni. */
export function lowBalanceMessage(f: BalanceForecast, threshold: number, account: string, today: string, hint?: string): string {
  const b = f.below!;
  const left = daysBetween(today, b.date);
  const lines = [
    `<b>${esc(account)} sotto ${eur0(threshold)} ${left <= 0 ? "già oggi" : left === 1 ? "domani" : `tra ${left} giorni`}</b>`,
    `Previsto ${eur0(b.balance)} ${left <= 0 ? "" : `${dayLong(b.date)} `}(oggi ${eur0(f.start)}).`,
  ];
  const before = f.events.filter((e) => e.date <= b.date && e.amount < 0).sort((a, c) => a.amount - c.amount).slice(0, 4);
  if (before.length) lines.push("", "Prima di allora escono:", ...before.map((e) => `• ${esc(e.label)}: ${eur0(-e.amount)}, ${dayLong(e.date)}`));
  if (f.daily > 0) lines.push(`• spese di tutti i giorni: circa ${eur0(f.daily)} al giorno`);
  lines.push("", hint ? esc(hint) : "Sposta qualcosa da un altro conto o rimanda una spesa non urgente.");
  return lines.join("\n");
}
