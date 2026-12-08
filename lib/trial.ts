/**
 * Prove gratuite e abbonamenti nuovi: il primo addebito di un servizio in abbonamento e il promemoria per
 * disdirlo 2 giorni prima del rinnovo. Logica pura (testata in trial.test.ts).
 */

import type { Movement } from "./flows";
import { categorize, type CatOpts } from "./categories";
import { addMonthsKeepDay, type Deadline } from "./deadlines";
import { displayParty, partyKey } from "./party";
import { spendDay } from "./trip";

/** Giorni di preavviso per disdire. */
export const TRIAL_REMIND_DAYS = 2;

/** Il primo addebito di un abbonamento: categoria Abbonamenti e nessuna spesa prima verso la stessa controparte. */
export function isFirstSubscriptionCharge(m: Movement, moves: Movement[], cat: CatOpts = {}): boolean {
  if (m.kind !== "out" || m.currency !== "EUR" || categorize(m, cat) !== "abbonamenti") return false;
  const key = partyKey(m.party);
  if (!key) return false;
  return !moves.some((x) => x.id !== m.id && x.kind === "out" && x.date <= m.date && partyKey(x.party) === key && !(x.date === m.date && x.id > m.id));
}

/** Il promemoria: "Disdici <servizio>" al rinnovo (un mese dopo l'addebito, o la data data), avviso 2 giorni prima. */
export function trialDeadline(name: string, renewal: string, amount: number | null, now = new Date()): Deadline {
  return {
    id: crypto.randomUUID(),
    name: `Disdici ${name}`.slice(0, 80),
    date: renewal,
    amount: amount && amount > 0 ? Math.round(amount * 100) / 100 : null,
    repeat: "none",
    remindDays: TRIAL_REMIND_DAYS,
    note: "Prova o abbonamento nuovo: se non ti serve, disdici prima del rinnovo. Se lo tieni, elimina il promemoria.",
    updatedAt: now.toISOString(),
  };
}

/** Il rinnovo di un abbonamento appena addebitato: lo stesso giorno del mese dopo. */
export const renewalOf = (m: Movement) => addMonthsKeepDay(spendDay(m), 1);

/** Nome leggibile del servizio. */
export const serviceName = (m: Movement) => displayParty(m.party).slice(0, 60);
