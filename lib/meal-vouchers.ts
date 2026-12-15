import { regularSlips, type Payslip } from "./payslip";

/** I buoni pasto di un mese, dal cedolino. count e value solo se il cedolino li dice. */
export type MealMonth = { month: string; total: number; count: number | null; value: number | null };

export type MealSummary = {
  /** Mese per mese dal primo cedolino con buoni, anche quelli a zero (ferie, malattia). */
  months: MealMonth[];
  latest: MealMonth;
  /** Anno dell'ultimo cedolino e quanto è arrivato in buoni da gennaio. */
  year: string;
  yearTotal: number;
  /** Buoni nell'anno: null se di qualche mese non si sa quanti erano. */
  yearCount: number | null;
  prevYear: string;
  prevYearTotal: number | null;
  /** Media degli ultimi 12 mesi (al massimo) con cedolino, contando anche quelli a zero. */
  avgMonth: number;
  avgCount: number | null;
  allTotal: number;
};

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Riepilogo dei buoni pasto dai cedolini (dal più vecchio); null se nessun cedolino ne ha. */
export function mealVoucherSummary(slips: Payslip[]): MealSummary | null {
  // Tredicesima e quattordicesima non hanno buoni: conterebbero come un mese a zero
  const sorted = regularSlips(slips).sort((a, b) => a.month.localeCompare(b.month));
  const first = sorted.findIndex((p) => (p.mealVouchers ?? 0) > 0);
  if (first < 0) return null;
  const months: MealMonth[] = sorted.slice(first).map((p) => {
    const total = r2(Math.max(0, p.mealVouchers ?? 0));
    return {
      month: p.month,
      total,
      count: total > 0 ? (p.mealVoucherCount ?? null) : 0,
      value: total > 0 ? (p.mealVoucherValue ?? null) : null,
    };
  });
  const latest = months.at(-1)!;
  const year = latest.month.slice(0, 4);
  const prevYear = String(Number(year) - 1);
  const inYear = months.filter((m) => m.month.startsWith(year));
  const inPrev = months.filter((m) => m.month.startsWith(prevYear));
  const sumCounts = (ms: MealMonth[]) => (ms.every((m) => m.count !== null) ? ms.reduce((s, m) => s + (m.count ?? 0), 0) : null);
  const recent = months.slice(-12);
  const recentCount = sumCounts(recent);
  return {
    months,
    latest,
    year,
    yearTotal: r2(inYear.reduce((s, m) => s + m.total, 0)),
    yearCount: sumCounts(inYear),
    prevYear,
    prevYearTotal: inPrev.length ? r2(inPrev.reduce((s, m) => s + m.total, 0)) : null,
    avgMonth: r2(recent.reduce((s, m) => s + m.total, 0) / recent.length),
    avgCount: recentCount === null ? null : Math.round((recentCount / recent.length) * 10) / 10,
    allTotal: r2(months.reduce((s, m) => s + m.total, 0)),
  };
}
