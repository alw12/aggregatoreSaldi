import { describe, expect, it } from "vitest";
import { fundView, monthsUntil, paymentsSince, shiftMonths, summarizeFunds, untilLabel, type PensionFund } from "@/lib/pension-calc";

const f = (p: Partial<PensionFund>): PensionFund => ({ id: "x", name: "Fondo", value: 0, contributed: null, note: null, updatedAt: "2026-12-01T10:00:00Z", ...p });
const v = (p: Partial<PensionFund>, today = "2026-12-06") => fundView(f(p), today);

describe("fondi pensione", () => {
  it("somma i valori; versato e guadagno solo sui fondi con il versato noto", () => {
    expect(summarizeFunds([v({ value: 12000, contributed: 10000 }), v({ value: 3000 })])).toEqual({ value: 15000, contributed: 10000, gain: 2000 });
  });
  it("nessun versato noto: null", () => {
    expect(summarizeFunds([v({ value: 500 })])).toEqual({ value: 500, contributed: null, gain: null });
    expect(summarizeFunds([])).toEqual({ value: 0, contributed: null, gain: null });
  });
});

describe("versamento mensile", () => {
  it("conta i giorni di versamento arrivati dopo la data", () => {
    expect(paymentsSince("2026-11-27", "2026-12-26")).toBe(0);
    expect(paymentsSince("2026-11-27", "2026-12-27")).toBe(1);
    expect(paymentsSince("2026-11-27", "2027-03-01")).toBe(3);
    expect(paymentsSince("2026-11-27", "2026-11-27")).toBe(0);
  });
  it("stessa data n mesi dopo", () => {
    expect(shiftMonths("2026-11-27", 2)).toBe("2027-01-27");
    expect(shiftMonths("2027-01-31", 1)).toBe("2027-02-28");
    expect(shiftMonths("2026-11-27", 0)).toBe("2026-11-27");
  });
  it("giorno 31: fine mese nei mesi più corti", () => {
    expect(paymentsSince("2027-01-31", "2027-02-27")).toBe(0);
    expect(paymentsSince("2027-01-31", "2027-02-28")).toBe(1);
    expect(paymentsSince("2027-01-31", "2027-04-30")).toBe(3);
  });
  it("somma i versamenti a valore e versato", () => {
    const x = v({ value: 260.69, contributed: 260.69, monthly: 260, asOf: "2026-11-27" }, "2027-01-27");
    expect(x).toMatchObject({ payments: 2, added: 520, current: 780.69, paid: 780.69, lastPayment: "2027-01-27" });
    expect(summarizeFunds([x])).toEqual({ value: 780.69, contributed: 780.69, gain: 0 });
  });
  it("senza versamento mensile o senza data: come prima", () => {
    expect(v({ value: 100, contributed: 90 }, "2030-01-01")).toMatchObject({ current: 100, paid: 90, payments: 0 });
    expect(v({ value: 100, monthly: 10 }, "2027-01-01")).toMatchObject({ payments: 1, current: 110, paid: null });
  });
});

describe("pensione pubblica", () => {
  it("mesi alla decorrenza", () => {
    expect(monthsUntil("2058-04", "2026-12-06")).toBe(31 * 12 + 4);
    expect(monthsUntil("2026-12", "2026-12-06")).toBe(0);
    expect(monthsUntil("2020-01", "2026-12-06")).toBe(0);
  });
  it("etichetta", () => {
    expect(untilLabel(31 * 12 + 4)).toBe("tra 31 anni e 4 mesi");
    expect(untilLabel(12)).toBe("tra 1 anno");
    expect(untilLabel(1)).toBe("tra 1 mese");
    expect(untilLabel(0)).toBe("già iniziata");
  });
});
