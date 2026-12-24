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
  const monthly = active.reduce((s, f) => s + (f.monthly ?? 0) + (f.extraYear ?? 0) / 12, 0);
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

/** `paid` nominale; `paidReal` e `values` in euro di oggi, per confrontarli sulla stessa scala. */
export type ProjectionPoint = { year: number; age: number | null; paid: number; paidReal: number; values: number[] };

/**
 * La curva della proiezione, un punto all'anno da oggi alla pensione: versato fin lì e valore in euro di oggi
 * per ogni scenario. `birthYear` per l'età accanto all'anno.
 */
export function projectionPath(p: Projection, today: string, birthYear: number | null = null): ProjectionPoint[] {
  const y0 = Number(today.slice(0, 4));
  const years = Math.ceil(p.months / 12);
  const out: ProjectionPoint[] = [];
  const monthDeflator = (1 + INFLATION) ** (1 / 12);
  let paidReal = p.capital;
  let counted = 0;
  for (let k = 0; k <= years; k++) {
    const months = Math.min(p.months, k * 12);
    const deflator = (1 + INFLATION) ** (months / 12);
    // Ogni versamento in euro di oggi: vale meno quanto più è lontano
    for (; counted < months; counted++) paidReal += p.monthly / monthDeflator ** (counted + 1);
    out.push({
      year: y0 + k,
      age: birthYear ? y0 + k - birthYear : null,
      paid: p.capital + p.monthly * months,
      paidReal,
      values: p.scenarios.map((s) => futureValue(p.capital, p.monthly, months, s.rate) / deflator),
    });
  }
  return out;
}

/** Rivalutazione annua del TFR lasciato in azienda: 1,5% più il 75% dell'inflazione (art. 2120 c.c.). */
export const TFR_REVALUATION = 0.015 + 0.75 * INFLATION;

/** Il TFR lasciato in azienda alla pensione: rivalutato ogni anno, lordo della tassa sulla rivalutazione. */
export function tfrAt(value: number, months: number): { value: number; real: number } {
  const years = months / 12;
  const nominal = value * (1 + TFR_REVALUATION) ** years;
  return { value: nominal, real: nominal / (1 + INFLATION) ** years };
}

/** È il TFR lasciato in azienda (non un fondo): dal nome. */
export const isTfr = (name: string) => /\btfr\b/i.test(name);
