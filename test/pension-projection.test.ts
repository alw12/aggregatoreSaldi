import { describe, expect, it } from "vitest";
import { futureValue, monthsBetween, projectPension, retirementMonth } from "@/lib/pension-projection";
import { fundView, type PensionFund } from "@/lib/pension-calc";

describe("valore futuro", () => {
  it("senza rendimento è la somma dei versamenti", () => {
    expect(futureValue(1000, 100, 12, 0)).toBe(2200);
  });
  it("capitale solo: cresce del rendimento annuo", () => {
    expect(futureValue(1000, 0, 24, 0.05)).toBeCloseTo(1102.5, 6);
  });
  it("versamenti mensili: rendita posticipata", () => {
    const i = 1.03 ** (1 / 12) - 1;
    expect(futureValue(0, 100, 12, 0.03)).toBeCloseTo(100 * (((1 + i) ** 12 - 1) / i), 6);
  });
  it("mesi già passati: il capitale", () => {
    expect(futureValue(500, 100, 0, 0.05)).toBe(500);
  });
});

describe("data della pensione", () => {
  it("decorrenza INPS se c'è, altrimenti compleanno", () => {
    expect(retirementMonth("2002-05-17", 67, "2070-01")).toBe("2070-01");
    expect(retirementMonth("2002-05-17", 67, null)).toBe("2069-05");
    expect(retirementMonth(null, 67, null)).toBeNull();
  });
  it("mesi mancanti", () => {
    expect(monthsBetween("2026-12-06", "2069-05")).toBe(42 * 12 + 5);
    expect(monthsBetween("2026-12-06", "2020-01")).toBe(0);
  });
});

describe("proiezione", () => {
  const f = (p: Partial<PensionFund>) => fundView({ id: "x", name: "F", value: 0, contributed: null, note: null, updatedAt: "2026-12-01T00:00:00Z", ...p }, "2026-12-06");
  it("solo i fondi con versamento mensile; tre scenari", () => {
    const p = projectPension([f({ value: 1000, monthly: 100, asOf: "2026-12-01" }), f({ id: "tfr", value: 5000 })], "2027-12", "2026-12-06")!;
    expect(p).toMatchObject({ months: 12, capital: 1000, monthly: 100, paidIn: 1200 });
    expect(p.scenarios.map((s) => s.rate)).toEqual([0.01, 0.03, 0.05]);
    expect(p.scenarios[0].value).toBeCloseTo(futureValue(1000, 100, 12, 0.01), 6);
    expect(p.scenarios[0].real).toBeCloseTo(p.scenarios[0].value / 1.02, 6);
  });
  it("nessun fondo con versamento: null", () => {
    expect(projectPension([f({ value: 5000 })], "2069-05", "2026-12-06")).toBeNull();
  });
});
