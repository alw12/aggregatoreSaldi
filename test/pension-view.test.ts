import { describe, expect, it } from "vitest";
import { projectPension, projectionPath, tfrAt, isTfr, TFR_REVALUATION } from "@/lib/pension-projection";
import { pensionMix } from "@/lib/pension-mix";
import type { PensionFundView } from "@/lib/pension-calc";
import type { Payslip } from "@/lib/payslip";

const fund = (current: number, monthly: number | null): PensionFundView =>
  ({ id: "f", name: "Fondo", value: current, contributed: current, monthly, note: null, updatedAt: "2026-11-27T00:00:00Z", current, paid: current, payments: 0, added: 0, lastPayment: "2026-11-27" }) as PensionFundView;

describe("proiezione nel tempo", () => {
  const p = projectPension([fund(1000, 100)], "2030-12", "2026-12-08")!;
  const path = projectionPath(p, "2026-12-08", 1996);

  it("un punto all'anno da oggi alla pensione, con età e versato", () => {
    expect(path.map((x) => x.year)).toEqual([2026, 2027, 2028, 2029, 2030]);
    expect(path[0]).toMatchObject({ age: 30, paid: 1000 });
    expect(path[0].values.every((v) => Math.abs(v - 1000) < 1e-9)).toBe(true);
    expect(path.at(-1)!.paid).toBe(1000 + 100 * 48);
    // In euro di oggi i versamenti futuri valgono meno
    expect(path[0].paidReal).toBe(1000);
    expect(path.at(-1)!.paidReal).toBeLessThan(path.at(-1)!.paid);
    expect(path.at(-1)!.paidReal).toBeGreaterThan(1000 + (100 * 48) / 1.02 ** 4);
  });

  it("l'ultimo punto coincide con gli scenari, e gli scenari sono in ordine", () => {
    const last = path.at(-1)!;
    p.scenarios.forEach((s, i) => expect(last.values[i]).toBeCloseTo(s.real, 6));
    expect(last.values[0]).toBeLessThan(last.values[1]);
    expect(last.values[1]).toBeLessThan(last.values[2]);
  });
});

describe("TFR in azienda", () => {
  it("si rivaluta dell'1,5% più il 75% dell'inflazione", () => {
    expect(TFR_REVALUATION).toBeCloseTo(0.03, 10);
    const t = tfrAt(1000, 24);
    expect(t.value).toBeCloseTo(1000 * 1.03 ** 2, 6);
    expect(t.real).toBeCloseTo(t.value / 1.02 ** 2, 6);
  });
  it("si riconosce dal nome", () => {
    expect(isTfr("TFR in azienda")).toBe(true);
    expect(isTfr("Amundi Seconda Pensione")).toBe(false);
  });
});

describe("chi versa nel fondo", () => {
  const slip = (month: string, extra: Partial<Payslip>): Payslip => ({ month, pensionEmployee: 0, pensionDeductible: null, tfrMonth: null, tfrToFund: false, ...extra }) as Payslip;
  it("tu, l'azienda (deducibili meno i tuoi) e il TFR dall'ultimo cedolino", () => {
    const mix = pensionMix([
      slip("2026-11", { pensionEmployee: 42, pensionDeductible: 88.2, tfrMonth: 160.5, tfrToFund: true }),
      slip("2026-10", { pensionEmployee: 0 }),
    ]);
    expect(mix).toEqual({ month: "2026-11", you: 42, employer: 46.2, tfr: 160.5, total: 248.7 });
  });
  it("niente fondo nel cedolino: null; TFR in azienda non conta", () => {
    expect(pensionMix([slip("2026-11", { tfrMonth: 150, tfrToFund: false })])).toBeNull();
    expect(pensionMix([])).toBeNull();
  });
});
