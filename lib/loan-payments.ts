/** Rate scalate in automatico dal debito quando passano sul conto: logica pura (testata in loan-payments.test.ts). */

import type { Movement } from "./flows";
import { partyKey } from "./party";

export type AutoPay = {
  since: string; // YYYY-MM-DD: contano solo le rate da questa data (l'importo inserito include quelle prima)
  paid: string[]; // mesi YYYY-MM già scalati
  last: string | null; // data dell'ultima rata scalata
};

type Payable = { amount: number; installment?: number | null; autoPay?: AutoPay | null };

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Il movimento è la rata? Uscita in EUR con lo stesso importo, al centesimo. */
export function isInstallment(m: Movement, installment: number): boolean {
  return m.currency === "EUR" && m.amount < 0 && Math.abs(-m.amount - installment) < 0.005;
}

const LOAN = /finanziament|prestito|\brat[ae]\b|mutuo/i;

/**
 * Gli addebiti di una rata, anche se l'importo cambia di poco (fino al 10%: spese d'incasso, un piano ricalcolato):
 * chi non torna al centesimo vale solo se lo dice la causale o se è la stessa controparte delle rate esatte.
 */
export function installmentDebits(moves: Movement[], installment: number): Movement[] {
  if (!(installment > 0)) return [];
  const same = new Set(moves.filter((m) => isInstallment(m, installment)).map((m) => partyKey(m.party)).filter(Boolean));
  return moves.filter(
    (m) =>
      isInstallment(m, installment) ||
      (m.kind !== "internal" && m.currency === "EUR" && m.amount < 0 && Math.abs(-m.amount - installment) <= installment * 0.1 && (LOAN.test(m.party) || same.has(partyKey(m.party)))),
  );
}

/** L'ultima rata passata, se non è quella scritta nel debito. */
export function changedInstallment(moves: Movement[], installment: number): { amount: number; date: string } | null {
  const last = installmentDebits(moves, installment).reduce<Movement | null>((a, m) => (!a || m.date > a.date ? m : a), null);
  return last && !isInstallment(last, installment) ? { amount: -last.amount, date: last.date } : null;
}

/**
 * Rate passate e non ancora scalate, al massimo una per mese: lo stesso addebito visto prima
 * "in attesa" e poi contabilizzato (con id diversi) non conta due volte.
 */
export function newInstallments(installment: number, auto: AutoPay, moves: Movement[]): { month: string; date: string }[] {
  const paid = new Set(auto.paid);
  const found = new Map<string, string>();
  for (const m of installmentDebits(moves, installment)) {
    if (m.date < auto.since) continue;
    const month = m.date.slice(0, 7);
    if (paid.has(month)) continue;
    const prev = found.get(month);
    if (!prev || m.date < prev) found.set(month, m.date);
  }
  return [...found].map(([month, date]) => ({ month, date })).sort((a, b) => a.month.localeCompare(b.month));
}

/** Debito con le rate nuove scalate (sempre dell'importo scritto nel debito: quello in più sono spese, non lo riduce); null se non c'è niente da scalare. */
export function applyInstallments<T extends Payable>(debt: T, moves: Movement[]): T | null {
  const { installment, autoPay } = debt;
  if (!autoPay || !installment || installment <= 0 || debt.amount <= 0) return null;
  const found = newInstallments(installment, autoPay, moves);
  if (!found.length) return null;
  return {
    ...debt,
    amount: Math.max(0, round2(debt.amount - installment * found.length)),
    autoPay: {
      since: autoPay.since,
      paid: [...autoPay.paid, ...found.map((f) => f.month)].slice(-60),
      last: found.at(-1)!.date,
    },
  };
}
