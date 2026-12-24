/**
 * Il mese dei conti comincia il giorno in cui arriva davvero lo stipendio, non quello scritto sul calendario:
 * a dicembre o prima di un ponte arriva giorni prima, e se il mese partisse dopo ne conterebbe due.
 * Logica pura (testata in pay-period.test.ts).
 */

import { businessDay, daysBetween, shift } from "./bank-days";
import type { Movement } from "./flows";
import { addMonths, periodCfg, plannedDay, type PeriodCfg } from "./period";
import { isSalary, SALARY_RE } from "./salary";

/** Quanti giorni prima o dopo il giorno previsto un accredito è ancora lo stipendio di quel mese. */
const NEAR = 4;
/** Le mensilità in più non aprono un mese. */
const EXTRA_PAY = /tredicesim|quattordicesim|13[ªa^]|14[ªa^]|gratifica/i;

/** Impostazione del budget più gli inizi veri dagli stipendi in `moves`. Vale solo con "il mese segue lo stipendio". */
export function payPeriod(budget: Parameters<typeof periodCfg>[0], moves: Movement[]): PeriodCfg {
  const p = periodCfg(budget);
  if (p.start <= 1 || !p.weekend) return p;
  const income = moves.filter((m) => m.kind === "in" && !m.info?.pending);
  if (!income.length) return p;
  const dates = income.map((m) => m.date).sort();
  const starts: Record<string, string> = {};
  for (let key = dates[0].slice(0, 7); key <= addMonths(dates.at(-1)!.slice(0, 7), 2); key = addMonths(key, 1)) {
    const planned = plannedDay(key, p);
    const expected = businessDay(planned, -1);
    const from = shift(expected, -NEAR), to = shift(planned, NEAR);
    const near = income.filter((m) => m.date >= from && m.date <= to && !EXTRA_PAY.test(`${m.party} ${m.info?.text ?? ""}`) && isSalary(m, moves));
    // Chi scrive "stipendio" nella causale vince su chi assomiglia soltanto a uno stipendio
    const named = near.filter((m) => SALARY_RE.test(`${m.party} ${m.info?.text ?? ""}`));
    const far = (m: Movement) => Math.abs(daysBetween(expected, m.date));
    const pay = (named.length ? named : near).sort((a, b) => far(a) - far(b) || b.amount - a.amount)[0];
    if (pay && pay.date !== expected) starts[key] = pay.date;
  }
  return Object.keys(starts).length ? { ...p, starts } : p;
}

/** Il mese dei conti della panoramica, con gli stipendi veri. */
export const overviewPeriod = (o: { budget: Parameters<typeof periodCfg>[0]; moves?: Movement[]; rawMoves?: Movement[] }) => payPeriod(o.budget, o.rawMoves ?? o.moves ?? []);
