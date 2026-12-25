/**
 * Fra quanti giorni arrivano lo stipendio e la rata del prestito, dai pagamenti già visti sul conto:
 * il giorno del mese abituale (il più frequente), spostato al giorno lavorativo prima (stipendio) o dopo
 * (addebito della rata) quando cade di sabato, domenica o in un festivo nazionale. Logica pura (testata in
 * next-pay.test.ts).
 */

import { extraPays } from "./extra-pay";
import type { Movement } from "./flows";
import { addMonth, businessDay, dayOf, daysBetween, shift } from "./bank-days";
import { isSalary } from "./salary";
import { partyKey } from "./party";

export { addMonth, businessDay, dayOf, daysBetween, isBankHoliday } from "./bank-days";

export type NextPay = {
  date: string; // YYYY-MM-DD previsto
  days: number; // da oggi; negativo se è in ritardo
  amount: number | null; // l'ultimo importo visto
  day: number; // giorno del mese abituale
  seen: number; // quanti pagamenti hanno dato la stima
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

/** Il prossimo stipendio, dagli stipendi degli ultimi 6 mesi. La tredicesima del 15 non fa saltare lo stipendio del 24. */
export function nextSalary(moves: Movement[], today: string): NextPay | null {
  const since = shift(today, -190);
  const extra = new Set(extraPays(moves.filter((m) => m.date <= today)).map((m) => m.id));
  const pays = moves.filter((m) => m.date >= since && m.date <= today && !m.info?.pending && !extra.has(m.id) && isSalary(m, moves)).sort((a, b) => a.date.localeCompare(b.date));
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
