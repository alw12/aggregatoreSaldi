/**
 * Valore dei Buoni Fruttiferi Postali: logica pura (testata in bonds.test.ts); la lettura e scrittura su
 * Redis è in bonds.ts.
 */

export type Bond = {
  id: string;
  name: string; // es. "BFP 3x4" o la serie
  capital: number; // valore nominale sottoscritto, EUR
  subscribedAt: string; // YYYY-MM-DD
  maturityYears: number | null; // durata massima; oltre non matura più interessi
  grossRate: number | null; // tasso annuo lordo effettivo a scadenza, in %
  manualValue: number | null; // valore di rimborso netto di oggi, letto dall'app BancoPosta
  /** Valore netto a scadenza (app BancoPosta ▸ "a scadenza"): da qui si stima il valore di oggi. */
  maturityValue?: number | null;
  updatedAt: string;
};

export type BondView = Bond & {
  value: number; // EUR, netto, oggi
  /** manuale = inserito; scadenza = stimato dal valore a scadenza; stima = stimato dal tasso; nominale = senza interessi. */
  valueSource: "manuale" | "scadenza" | "stima" | "nominale";
  yearsHeld: number; // anni interi trascorsi dalla sottoscrizione (al massimo la durata)
  matured: boolean;
  /** Netto a scadenza: quello inserito o la stima dal tasso; null se non si sa. */
  maturityNet: number | null;
  /** Giorno della scadenza (sottoscrizione + durata); null senza durata. */
  maturityDate: string | null;
  /**
   * Il valore inserito come "di oggi" è quasi uguale a quello a scadenza, che è lontana: probabilmente è
   * stato copiato il valore a scadenza (gli interessi di 20 anni contati come già maturati).
   */
  looksLikeMaturity: boolean;
};

/** Ritenuta sugli interessi dei BFP (aliquota agevolata titoli di Stato). */
export const BOND_TAX = 0.125;

const r2 = (n: number) => Math.round(n * 100) / 100;

function fullYearsSince(isoDate: string, now: Date): number {
  const d = new Date(`${isoDate}T00:00:00Z`);
  let years = now.getUTCFullYear() - d.getUTCFullYear();
  const anniversary = Date.UTC(now.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  if (now.getTime() < anniversary) years -= 1;
  return Math.max(0, years);
}

/** Netto dopo `years` anni a interessi composti annui `rate` (in decimali), con la ritenuta sugli interessi. */
const netAfter = (capital: number, rate: number, years: number) => capital + capital * (Math.pow(1 + rate, years) - 1) * (1 - BOND_TAX);

/** Tasso annuo lordo (in decimali) che porta `capital` al netto `net` in `years` anni. */
function rateFromNet(capital: number, net: number, years: number): number {
  if (net <= capital || years <= 0) return 0;
  return Math.pow(1 + (net - capital) / (1 - BOND_TAX) / capital, 1 / years) - 1;
}

/**
 * Valore netto di oggi: quello inserito a mano se c'è; altrimenti stimato a interessi composti annui sugli
 * anni interi trascorsi (al netto del 12,5%), con il tasso implicito nel valore a scadenza se c'è, se no con
 * il tasso lordo. La stima è approssimata: alcuni buoni (es. 3x4) riconoscono gli interessi solo a
 * scaglioni, e gli ordinari hanno tassi che salgono negli anni: il valore esatto è quello dell'app BancoPosta.
 */
export function valueBond(b: Bond, now = new Date()): BondView {
  const elapsed = fullYearsSince(b.subscribedAt, now);
  const N = b.maturityYears;
  const matured = N !== null && elapsed >= N;
  const yearsHeld = N !== null ? Math.min(elapsed, N) : elapsed;
  const maturityValue = b.maturityValue ?? null;
  let maturityDate: string | null = null;
  if (N !== null) {
    const d = new Date(`${b.subscribedAt}T00:00:00Z`);
    d.setUTCFullYear(d.getUTCFullYear() + N);
    maturityDate = d.toISOString().slice(0, 10);
  }
  const fromMaturity = maturityValue !== null && N !== null ? rateFromNet(b.capital, maturityValue, N) : null;
  const rate = fromMaturity ?? (b.grossRate !== null ? b.grossRate / 100 : null);
  const maturityNet = maturityValue ?? (rate !== null && N !== null ? r2(netAfter(b.capital, rate, N)) : null);
  const estimate = rate !== null ? netAfter(b.capital, rate, yearsHeld) : null;

  const base = { ...b, yearsHeld, matured, maturityNet, maturityDate, looksLikeMaturity: false };
  if (b.manualValue !== null) {
    const looksLikeMaturity =
      !matured &&
      N !== null &&
      N - yearsHeld >= 2 &&
      maturityNet !== null &&
      maturityNet > b.capital &&
      Math.abs(b.manualValue - maturityNet) <= maturityNet * 0.01 &&
      (maturityValue !== null || (estimate !== null && estimate < b.manualValue * 0.97));
    return { ...base, value: b.manualValue, valueSource: "manuale", looksLikeMaturity };
  }
  if (estimate === null) return { ...base, value: b.capital, valueSource: "nominale" };
  return { ...base, value: estimate, valueSource: fromMaturity !== null ? "scadenza" : "stima" };
}
