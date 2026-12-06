/** Proiezione del fondo pensione fino alla pensione, con rendimenti ipotetici. Logica pura. */

import type { PensionFundView } from "./pension-calc";

/** Rendimenti annui netti ipotetici: prudente, intermedio, ottimista. Non sono previsioni. */
export const SCENARIOS = [0.01, 0.03, 0.05] as const;
/** Inflazione ipotetica per esprimere il risultato in euro di oggi. */
export const INFLATION = 0.02;
/** Il capitale spalmato su 20 anni di pensione, per avere un ordine di grandezza mensile. */
export const PAYOUT_YEARS = 20;

/** Valore futuro di un capitale più un versamento mensile costante, con capitalizzazione mensile. */
export function futureValue(capital: number, monthly: number, months: number, annualRate: number): number {
  if (months <= 0) return capital;
  if (annualRate === 0) return capital + monthly * months;
  const i = (1 + annualRate) ** (1 / 12) - 1;
  const g = (1 + i) ** months;
  return capital * g + monthly * ((g - 1) / i);
}

/** Mesi interi da `today` (YYYY-MM-DD) a `until` (YYYY-MM o YYYY-MM-DD), 0 se già passato. */
export function monthsBetween(today: string, until: string): number {
  const [ty, tm] = today.split("-").map(Number);
  const [uy, um] = until.split("-").map(Number);
  return Math.max(0, (uy - ty) * 12 + (um - tm));
}

/** Mese di pensionamento: la decorrenza INPS se c'è, altrimenti il compleanno dell'età scelta. */
export function retirementMonth(birthDate: string | null, retireAge: number, publicFrom: string | null): string | null {
  if (publicFrom) return publicFrom;
  if (!birthDate) return null;
  return `${Number(birthDate.slice(0, 4)) + retireAge}-${birthDate.slice(5, 7)}`;
}

export type Projection = {
  retireMonth: string;
  months: number;
  capital: number; // valore di oggi dei fondi con versamento mensile
  monthly: number; // versamento mensile totale
  paidIn: number; // quanto verserai ancora da qui alla pensione
  scenarios: { rate: number; value: number; real: number; payout: number }[];
};

export function projectPension(funds: PensionFundView[], retireMonth: string, today: string): Projection | null {
  const active = funds.filter((f) => (f.monthly ?? 0) > 0);
  if (!active.length) return null;
  const months = monthsBetween(today, retireMonth);
  const capital = active.reduce((s, f) => s + f.current, 0);
  const monthly = active.reduce((s, f) => s + (f.monthly ?? 0), 0);
  const deflator = (1 + INFLATION) ** (months / 12);
  return {
    retireMonth,
    months,
    capital,
    monthly,
    paidIn: monthly * months,
    scenarios: SCENARIOS.map((rate) => {
      const value = futureValue(capital, monthly, months, rate);
      const real = value / deflator;
      return { rate, value, real, payout: real / (PAYOUT_YEARS * 12) };
    }),
  };
}
