import { describe, expect, it } from "vitest";
import { PENSION_CAP, marginalRate, pensionDeduction } from "@/lib/pension-tax";
import type { Payslip } from "@/lib/payslip";

const slip = (month: string, p: Partial<Payslip> = {}): Payslip => ({
  month, payDate: null, employer: null, birthDate: null, gross: 2400, deductions: 500, net: 1900, taxable: 2000, irpef: 200, inps: 220,
  surcharges: 50, pensionEmployee: 0, pensionDeductible: null, pensionFund: null, tfrMonth: 160, tfrToFund: false, tfrPriorYears: null,
  tfrYear: null, tfrFundYear: null, taxableYear: null, mealVouchers: null, leaveHours: null, rolHours: null, uploadedAt: "", ...p,
});

describe("aliquota marginale IRPEF", () => {
  it("scaglioni", () => {
    expect(marginalRate(20_000)).toBe(0.23);
    expect(marginalRate(28_000)).toBe(0.23);
    expect(marginalRate(35_000)).toBe(0.33);
    expect(marginalRate(60_000)).toBe(0.43);
  });
});

describe("deduzione del fondo pensione", () => {
  it("dedotto, proiezione a fine anno, spazio e IRPEF risparmiata", () => {
    const d = pensionDeduction([slip("2026-10", { taxableYear: 20_000 }), slip("2026-11", { pensionDeductible: 100, taxableYear: 22_000 })], "2026");
    expect(d).toMatchObject({ months: 1, deducted: 100, projected: 200, room: PENSION_CAP - 200, taxableYear: 26_000, rate: 0.23, saved: 23, savedProjected: 46 });
  });
  it("oltre il tetto conta solo il tetto", () => {
    const d = pensionDeduction([slip("2026-01", { pensionDeductible: 1000, taxableYear: 3_000 })], "2026");
    expect(d).toMatchObject({ projected: PENSION_CAP, room: 0 });
  });
  it("nessun contributo nell'anno: null", () => {
    expect(pensionDeduction([slip("2026-11")], "2026")).toBeNull();
    expect(pensionDeduction([slip("2026-11", { pensionDeductible: 50 })], "2025")).toBeNull();
  });
});
