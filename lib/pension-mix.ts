/** Chi mette i soldi nel fondo pensione ogni mese, dall'ultimo cedolino. Logica pura (testata in pension-mix.test.ts). */

import { regularSlips, type Payslip } from "./payslip";

export type PensionMix = { month: string; you: number; employer: number; tfr: number; total: number };

/** null se l'ultimo cedolino del mese (non la tredicesima) non ha versamenti al fondo. */
export function pensionMix(slips: Payslip[]): PensionMix | null {
  const last = regularSlips(slips).sort((a, b) => a.month.localeCompare(b.month)).at(-1);
  if (!last) return null;
  const you = Math.max(0, last.pensionEmployee ?? 0);
  // I contributi deducibili sono i tuoi più quelli dell'azienda
  const employer = Math.max(0, (last.pensionDeductible ?? 0) - you);
  const tfr = last.tfrToFund ? Math.max(0, last.tfrMonth ?? 0) : 0;
  const total = you + employer + tfr;
  if (total <= 0) return null;
  const r2 = (n: number) => Math.round(n * 100) / 100;
  return { month: last.month, you: r2(you), employer: r2(employer), tfr: r2(tfr), total: r2(total) };
}
