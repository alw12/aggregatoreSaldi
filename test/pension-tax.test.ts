import { describe, expect, it } from "vitest";
import { PENSION_CAP, fundPayoutTax, irpef, marginalRate, pensionDeduction, pensionNet, pensionerCredit, publicPensionNet } from "@/lib/pension-tax";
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

describe("pensione pubblica netta", () => {
  it("IRPEF a scaglioni", () => {
    expect(irpef(20_000)).toBeCloseTo(4_600);
    expect(irpef(40_000)).toBeCloseTo(6_440 + 3_960);
    expect(irpef(60_000)).toBeCloseTo(6_440 + 7_260 + 4_300);
  });

  it("detrazione da pensione", () => {
    expect(pensionerCredit(8_000)).toBe(1_955);
    expect(pensionerCredit(28_000)).toBeCloseTo(700);
    expect(pensionerCredit(50_000)).toBeCloseTo(0);
    expect(pensionerCredit(70_000)).toBe(0);
  });

  it("3.449 lordi al mese per 13 mensilità: circa 2.470 netti", () => {
    const n = pensionNet(3_449);
    // 44.837 l'anno: IRPEF 11.996,21 - detrazione 164,28 + addizionali 896,74
    expect(n.net).toBeCloseTo((44_837 - (11_996.21 - 164.28 + 896.74)) / 13, 0);
    expect(n.net + n.tax).toBeCloseTo(3_449, 1);
  });

  it("pensione bassa: la detrazione azzera l'IRPEF, restano le addizionali", () => {
    expect(pensionNet(600).net).toBeCloseTo(600 * 0.98, 1);
  });

  it("stima già netta: resta com'è; senza indicazione è lorda", () => {
    const base = { from: "2070-01", note: null, updatedAt: "2026-12-06" };
    expect(publicPensionNet({ ...base, monthly: 2_000, gross: false })).toBe(2_000);
    expect(publicPensionNet({ ...base, monthly: 3_449 })).toBe(pensionNet(3_449).net);
    // L'anticipata usa lo stesso lordo/netto della vecchiaia
    expect(publicPensionNet({ ...base, monthly: 3_449, early: { monthly: 2_612, from: "2068-06" } }, 2_612)).toBe(pensionNet(2_612).net);
    expect(publicPensionNet({ ...base, monthly: 2_000, gross: false }, 1_500)).toBe(1_500);
  });

  it("tassa sulla rendita del fondo: dal 15% al 9%", () => {
    expect(fundPayoutTax(10)).toBe(0.15);
    expect(fundPayoutTax(25)).toBeCloseTo(0.12);
    expect(fundPayoutTax(46)).toBe(0.09);
  });
});
