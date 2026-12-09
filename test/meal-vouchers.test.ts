import { describe, expect, it } from "vitest";
import { mealVoucherSummary } from "@/lib/meal-vouchers";
import type { Payslip } from "@/lib/payslip";

const slip = (month: string, mealVouchers: number | null, count?: number | null, value?: number | null) =>
  ({ month, net: 1800, mealVouchers, mealVoucherCount: count, mealVoucherValue: value }) as Payslip;

describe("buoni pasto", () => {
  it("nessun cedolino con buoni: niente riepilogo", () => {
    expect(mealVoucherSummary([slip("2026-01", null), slip("2026-02", 0)])).toBeNull();
  });

  it("anno, anno prima, media e mesi a zero", () => {
    const s = mealVoucherSummary([
      slip("2025-10", null), // prima dei buoni: fuori
      slip("2025-11", 160, 20, 8),
      slip("2025-12", 128, 16, 8),
      slip("2026-02", 152, 19, 8), // fuori ordine: si riordina
      slip("2026-01", 168, 21, 8),
      slip("2026-03", null), // ferie: conta come zero
    ])!;
    expect(s.months.map((m) => [m.month, m.total, m.count])).toEqual([
      ["2025-11", 160, 20], ["2025-12", 128, 16], ["2026-01", 168, 21], ["2026-02", 152, 19], ["2026-03", 0, 0],
    ]);
    expect(s).toMatchObject({ year: "2026", yearTotal: 320, yearCount: 40, prevYear: "2025", prevYearTotal: 288, allTotal: 608 });
    expect(s.latest).toMatchObject({ month: "2026-03", total: 0 });
    expect(s.avgMonth).toBe(121.6);
    expect(s.avgCount).toBe(15.2);
  });

  it("cedolini caricati prima, senza quantità: solo gli importi", () => {
    const s = mealVoucherSummary([slip("2026-01", 160), slip("2026-02", 144, 18, 8)])!;
    expect(s).toMatchObject({ yearTotal: 304, yearCount: null, avgCount: null, prevYearTotal: null });
  });
});
