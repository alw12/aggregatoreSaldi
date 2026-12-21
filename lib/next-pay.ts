/**
 * Fra quanti giorni arrivano lo stipendio e la rata del prestito, dai pagamenti già visti sul conto:
 * il giorno del mese abituale (il più frequente), spostato al giorno lavorativo prima (stipendio) o dopo
 * (addebito della rata) quando cade di sabato, domenica o in un festivo nazionale. Logica pura (testata in
 * next-pay.test.ts).
 */

import type { Movement } from "./flows";
import { isSalary } from "./salary";
import { partyKey } from "./party";

export type NextPay = {
  date: string; // YYYY-MM-DD previsto
  days: number; // da oggi; negativo se è in ritardo
  amount: number | null; // l'ultimo importo visto
  day: number; // giorno del mese abituale
  seen: number; // quanti pagamenti hanno dato la stima
};

const DAY = 86_400_000;
const toTime = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
const toIso = (t: number) => new Date(t).toISOString().slice(0, 10);
export const daysBetween = (from: string, to: string) => Math.round((toTime(to) - toTime(from)) / DAY);
const shift = (iso: string, n: number) => toIso(toTime(iso) + n * DAY);

/** Domenica di Pasqua (algoritmo di Gauss, calendario gregoriano). */
function easter(year: number): string {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

const FIXED = new Set(["01-01", "01-06", "04-25", "05-01", "06-02", "08-15", "11-01", "12-08", "12-25", "12-26"]);

/** Sabato, domenica o festa nazionale (con il lunedì dell'Angelo): le banche non lavorano. */
export function isBankHoliday(iso: string): boolean {
  const wd = new Date(toTime(iso)).getUTCDay();
  if (wd === 0 || wd === 6) return true;
  if (FIXED.has(iso.slice(5))) return true;
  return iso === shift(easter(Number(iso.slice(0, 4))), 1);
}

/** Il primo giorno lavorativo andando indietro (-1) o avanti (+1), compreso `iso`. */
export function businessDay(iso: string, dir: -1 | 1): string {
  let d = iso;
  for (let n = 0; n < 10 && isBankHoliday(d); n++) d = shift(d, dir);
  return d;
}

/** Il giorno `day` del mese `ym` (YYYY-MM), o l'ultimo se il mese è più corto. */
export function dayOf(ym: string, day: number): string {
  const [y, m] = ym.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${ym}-${String(Math.min(day, last)).padStart(2, "0")}`;
}

export const addMonth = (ym: string, n: number) => {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
};

/** Il giorno del mese più frequente; a pari merito il più recente. */
export function usualDay(dates: string[]): number {
  const count = new Map<number, { n: number; last: string }>();
  for (const d of dates) {
    const k = Number(d.slice(8, 10));
    const c = count.get(k) ?? { n: 0, last: d };
    count.set(k, { n: c.n + 1, last: d > c.last ? d : c.last });
  }
  return [...count].sort((a, b) => b[1].n - a[1].n || b[1].last.localeCompare(a[1].last))[0][0];
}

/**
 * Il prossimo pagamento mensile dopo quelli in `dates`: il giorno abituale del primo mese che viene almeno
 * 10 giorni dopo l'ultimo, spostato sul giorno lavorativo. Se la data è già passata il pagamento è in
 * ritardo (giorni negativi); oltre 10 giorni di ritardo si considera smesso (null).
 */
export function nextPayment(dates: string[], today: string, dir: -1 | 1, amount: number | null = null): NextPay | null {
  if (!dates.length) return null;
  const sorted = [...dates].sort();
  const last = sorted.at(-1)!;
  const day = usualDay(sorted.slice(-6));
  let date: string | null = null;
  for (let k = 0; k < 3 && !date; k++) {
    const d = businessDay(dayOf(addMonth(last.slice(0, 7), k), day), dir);
    if (daysBetween(last, d) >= 10) date = d;
  }
  if (!date) return null;
  const days = daysBetween(today, date);
  if (days < -10) return null;
  return { date, days, amount, day, seen: sorted.length };
}

/** Il prossimo stipendio, dagli stipendi degli ultimi 6 mesi. */
export function nextSalary(moves: Movement[], today: string): NextPay | null {
  const since = shift(today, -190);
  const pays = moves.filter((m) => m.date >= since && m.date <= today && !m.info?.pending && isSalary(m, moves)).sort((a, b) => a.date.localeCompare(b.date));
  if (!pays.length) return null;
  return nextPayment(
    pays.map((m) => m.date),
    today,
    -1,
    pays.at(-1)!.amount,
  );
}

/**
 * La prossima rata di un prestito da `installment` € al mese: le uscite degli ultimi 6 mesi entro il 10%
 * dalla rata, dalla stessa controparte (quella che ricorre di più, meglio se nel nome c'è `name`).
 */
export function nextInstallment(moves: Movement[], installment: number, today: string, name = ""): NextPay | null {
  if (!(installment > 0)) return null;
  const since = shift(today, -190);
  const near = moves.filter((m) => m.kind !== "internal" && !m.toOwn && m.currency === "EUR" && m.amount < 0 && m.date >= since && m.date <= today && Math.abs(-m.amount - installment) <= installment * 0.1);
  const groups = new Map<string, Movement[]>();
  for (const m of near) groups.set(partyKey(m.party), [...(groups.get(partyKey(m.party)) ?? []), m]);
  const word = name.toLowerCase().split(/\s+/).find((w) => w.length >= 4 && !/prestito|finanziamento|rata|auto|macchina/.test(w));
  const months = (ms: Movement[]) => new Set(ms.map((m) => m.date.slice(0, 7))).size;
  const named = (ms: Movement[]) => (word && ms.some((m) => m.party.toLowerCase().includes(word)) ? 1 : 0);
  const best = [...groups.values()].sort((a, b) => named(b) - named(a) || months(b) - months(a))[0];
  if (!best) return null;
  best.sort((a, b) => a.date.localeCompare(b.date));
  return nextPayment(
    best.map((m) => m.date),
    today,
    1,
    -best.at(-1)!.amount,
  );
}
