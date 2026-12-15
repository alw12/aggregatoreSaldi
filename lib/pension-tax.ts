/** Deduzione dei contributi al fondo pensione (art. 10 TUIR), dai cedolini. Logica pura. */

import { regularSlips, type Payslip } from "./payslip";
import type { PublicPension } from "./pension-calc";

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

/** IRPEF lorda (prima delle detrazioni) su un reddito imponibile annuo. */
export function irpef(taxable: number): number {
  let tax = 0;
  let floor = 0;
  for (const [limit, rate] of BRACKETS) {
    if (taxable > floor) tax += (Math.min(taxable, limit) - floor) * rate;
    floor = limit;
  }
  return tax;
}

/** Detrazione per redditi da pensione (art. 13, comma 3, TUIR). */
export function pensionerCredit(income: number): number {
  if (income <= 8_500) return 1_955;
  if (income <= 28_000) return 700 + (1_255 * (28_000 - income)) / 19_500;
  if (income <= 50_000) return (700 * (50_000 - income)) / 22_000;
  return 0;
}

/** Addizionali regionale e comunale insieme, in media: dipendono da dove abiti. */
export const SURCHARGES = 0.02;

export type PensionNet = { gross: number; net: number; tax: number; rate: number };

/** Netto al mese di una pensione pubblica lorda: 13 mensilità, IRPEF meno detrazione da pensione, addizionali medie. */
export function pensionNet(grossMonthly: number): PensionNet {
  const income = grossMonthly * 13;
  const tax = Math.max(0, irpef(income) - pensionerCredit(income)) + income * SURCHARGES;
  const r2 = (n: number) => Math.round(n * 100) / 100;
  return { gross: r2(grossMonthly), net: r2((income - tax) / 13), tax: r2(tax / 13), rate: income > 0 ? tax / income : 0 };
}

/** Il netto al mese della pensione pubblica inserita, che sia lorda o netta; `monthly` per l'anticipata. */
export function publicPensionNet(p: PublicPension, monthly = p.monthly): number {
  return p.gross === false ? monthly : pensionNet(monthly).net;
}

/** Tassa sulla rendita del fondo pensione: 15%, meno 0,3 punti per ogni anno oltre il 15°, fino al 9%. */
export function fundPayoutTax(years: number): number {
  return Math.max(0.09, 0.15 - 0.003 * Math.max(0, Math.floor(years) - 15));
}

export type PensionDeduction = {
  year: string;
  months: number; // cedolini del mese (non tredicesima) dell'anno con il fondo pensione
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
  // Dedotto: tutti i cedolini, tredicesima compresa; il ritmo dei mesi che mancano viene da quelli del mese
  const withFund = inYear.filter((p) => (p.pensionDeductible ?? 0) > 0);
  const regular = regularSlips(inYear);
  const regularFund = regular.filter((p) => (p.pensionDeductible ?? 0) > 0);
  const last = regular.at(-1) ?? inYear.at(-1);
  if (!withFund.length || !last) return null;
  const deducted = withFund.reduce((s, p) => s + (p.pensionDeductible ?? 0), 0);
  const lastMonth = Number(last.month.slice(5, 7));
  const projected = Math.min(PENSION_CAP, deducted + ((regularFund.at(-1) ?? withFund.at(-1)!).pensionDeductible ?? 0) * (12 - lastMonth));
  // L'imponibile progressivo più alto dell'anno (tredicesima e cedolino di dicembre hanno lo stesso mese), portato
  // a 12 mensilità più la tredicesima: quella vera se c'è già, altrimenti stimata come un mese
  const progressive = Math.max(0, ...inYear.map((p) => p.taxableYear ?? 0));
  const ytd = progressive || inYear.reduce((s, p) => s + (p.taxable ?? 0), 0);
  const extras = inYear.filter((p) => p.extra).reduce((s, p) => s + (p.taxable ?? 0), 0);
  const taxableYear = extras > 0 ? ((ytd - extras) / lastMonth) * 12 + extras : (ytd / lastMonth) * 13;
  const rate = marginalRate(taxableYear);
  const r2 = (n: number) => Math.round(n * 100) / 100;
  return {
    year,
    months: regularFund.length,
    deducted: r2(deducted),
    projected: r2(projected),
    room: r2(Math.max(0, PENSION_CAP - projected)),
    taxableYear: Math.round(taxableYear),
    rate,
    saved: r2(Math.min(deducted, PENSION_CAP) * rate),
    savedProjected: r2(projected * rate),
  };
}
