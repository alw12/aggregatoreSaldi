/** Deduzione dei contributi al fondo pensione (art. 10 TUIR), dai cedolini. Logica pura. */

import type { Payslip } from "./payslip";

/** Tetto annuo dei contributi deducibili (tuoi + datore di lavoro; il TFR non conta). */
export const PENSION_CAP = 5164.57;

/** Scaglioni IRPEF 2026: 23% fino a 28.000 €, 33% fino a 50.000 €, 43% oltre. */
const BRACKETS: [number, number][] = [
  [28_000, 0.23],
  [50_000, 0.33],
  [Infinity, 0.43],
];

/** Aliquota IRPEF marginale per un reddito imponibile annuo. */
export function marginalRate(taxable: number): number {
  return BRACKETS.find(([limit]) => taxable <= limit)![1];
}

export type PensionDeduction = {
  year: string;
  months: number; // cedolini dell'anno con il fondo pensione
  deducted: number; // dedotto in busta finora
  projected: number; // a fine anno, se i versamenti restano quelli dell'ultimo mese
  room: number; // spazio sotto il tetto a fine anno
  taxableYear: number; // imponibile annuo stimato
  rate: number; // aliquota marginale
  saved: number; // IRPEF risparmiata finora
  savedProjected: number; // IRPEF risparmiata a fine anno
};

/** null se nell'anno non c'è nessun cedolino con contributi deducibili. */
export function pensionDeduction(slips: Payslip[], year: string): PensionDeduction | null {
  const inYear = slips.filter((p) => p.month.startsWith(`${year}-`)).sort((a, b) => a.month.localeCompare(b.month));
  const withFund = inYear.filter((p) => (p.pensionDeductible ?? 0) > 0);
  const last = inYear.at(-1);
  if (!withFund.length || !last) return null;
  const deducted = withFund.reduce((s, p) => s + (p.pensionDeductible ?? 0), 0);
  const lastMonth = Number(last.month.slice(5, 7));
  const projected = Math.min(PENSION_CAP, deducted + (withFund.at(-1)!.pensionDeductible ?? 0) * (12 - lastMonth));
  // L'imponibile progressivo del cedolino, portato a 13 mensilità
  const ytd = last.taxableYear ?? inYear.reduce((s, p) => s + (p.taxable ?? 0), 0);
  const taxableYear = (ytd / lastMonth) * 13;
  const rate = marginalRate(taxableYear);
  const r2 = (n: number) => Math.round(n * 100) / 100;
  return {
    year,
    months: withFund.length,
    deducted: r2(deducted),
    projected: r2(projected),
    room: r2(Math.max(0, PENSION_CAP - projected)),
    taxableYear: Math.round(taxableYear),
    rate,
    saved: r2(Math.min(deducted, PENSION_CAP) * rate),
    savedProjected: r2(projected * rate),
  };
}
