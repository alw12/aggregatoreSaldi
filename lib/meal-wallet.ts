/**
 * Buoni pasto come conto a mano: ogni mese, il giorno scelto, arrivano N buoni da X € (18 da 8 € di
 * default); i buoni usati si segnano a mano. Saldo, consumo medio e per quanto bastano. Logica pura
 * (testata in meal-wallet.test.ts); il salvataggio è in meal-wallet-store.ts.
 */

import { businessDay } from "./bank-days";
import { addMonthsKeepDay } from "./deadlines";

export type MealWalletSettings = {
  perMonth: number; // buoni che arrivano ogni mese
  value: number; // valore di un buono in €
  day: number; // giorno del mese in cui arrivano (1-28; lo stipendio, di solito)
  since: string; // da quando si contano (YYYY-MM-DD): il giorno in cui hai scritto il saldo
  startCount: number; // buoni che avevi quel giorno
};

export const MEAL_DEFAULT: Omit<MealWalletSettings, "since"> = { perMonth: 18, value: 8, day: 27, startCount: 0 };

export type MealUse = { id: string; date: string; count: number; note: string | null };

export type MealWallet = {
  count: number; // buoni che hai adesso
  amount: number; // quanto valgono
  credited: number; // buoni arrivati da `since`
  used: number; // buoni usati da `since`
  usedThisMonth: number; // dall'ultimo accredito
  avgUse: number | null; // buoni usati al mese, in media (null con meno di un mese di dati)
  monthsLeft: number | null; // per quanti mesi bastano a questo ritmo, senza contare gli accrediti
  nextCredit: string;
  lastCredit: string | null;
  months: { month: string; credited: number; used: number }[]; // dal più recente, al massimo 12
};

const r2 = (n: number) => Math.round(n * 100) / 100;
const days = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

/** Le date degli accrediti da `since` (escluso: il saldo di quel giorno li comprende già) a `today` compreso. */
export function creditDates(s: Pick<MealWalletSettings, "day" | "since">, today: string): string[] {
  const out: string[] = [];
  const first = `${s.since.slice(0, 7)}-${String(s.day).padStart(2, "0")}`;
  for (let n = 0; n < 600; n++) {
    const d = businessDay(addMonthsKeepDay(first, n, s.day), -1);
    if (d > today) break;
    if (d > s.since) out.push(d);
  }
  return out;
}

export function nextCreditDate(s: Pick<MealWalletSettings, "day">, today: string): string {
  const d = `${today.slice(0, 7)}-${String(s.day).padStart(2, "0")}`;
  const paid = businessDay(d, -1);
  return paid > today ? paid : businessDay(addMonthsKeepDay(d, 1, s.day), -1);
}

export function mealWallet(s: MealWalletSettings, uses: MealUse[], today: string): MealWallet {
  const credits = creditDates(s, today);
  const valid = uses.filter((u) => u.date >= s.since && u.date <= today);
  const credited = credits.length * s.perMonth;
  const used = valid.reduce((t, u) => t + u.count, 0);
  const count = s.startCount + credited - used;
  const lastCredit = credits.at(-1) ?? null;
  const usedThisMonth = valid.filter((u) => !lastCredit || u.date >= lastCredit).reduce((t, u) => t + u.count, 0);
  const span = days(s.since, today);
  const avgUse = span >= 28 ? r2((used / span) * 30.4375) : null;
  // Mesi "da accredito ad accredito", etichettati con il mese dell'accredito
  const months = new Map<string, { credited: number; used: number }>();
  for (const d of credits) months.set(d.slice(0, 7), { credited: s.perMonth, used: 0 });
  for (const u of valid) {
    const from = [...credits].reverse().find((d) => d <= u.date);
    const key = (from ?? s.since).slice(0, 7);
    const m = months.get(key) ?? { credited: 0, used: 0 };
    months.set(key, { ...m, used: m.used + u.count });
  }
  return {
    count,
    amount: r2(count * s.value),
    credited,
    used,
    usedThisMonth,
    avgUse,
    monthsLeft: avgUse && avgUse > 0 ? Math.round((Math.max(0, count) / avgUse) * 10) / 10 : null,
    nextCredit: nextCreditDate(s, today),
    lastCredit,
    months: [...months.entries()]
      .map(([month, v]) => ({ month, ...v }))
      .sort((a, b) => b.month.localeCompare(a.month))
      .slice(0, 12),
  };
}

/** Impostazioni valide (o un errore in italiano). */
export function validateMealSettings(s: MealWalletSettings): string | null {
  if (!Number.isInteger(s.perMonth) || s.perMonth < 0 || s.perMonth > 31) return "Buoni al mese: un numero intero da 0 a 31";
  if (!(s.value > 0 && s.value <= 50)) return "Valore del buono tra 0 e 50 €";
  if (!Number.isInteger(s.day) || s.day < 1 || s.day > 28) return "Giorno dell’accredito da 1 a 28";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s.since)) return "Data non valida";
  if (!Number.isInteger(s.startCount) || s.startCount < 0 || s.startCount > 1000) return "Buoni che hai adesso: un numero intero da 0 a 1000";
  return null;
}
