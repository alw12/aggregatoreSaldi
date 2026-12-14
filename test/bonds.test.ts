import { describe, expect, it } from "vitest";
import { valueBond, type Bond } from "@/lib/bond-value";

const now = new Date("2026-12-14T10:00:00Z");
const bfp = (extra: Partial<Bond> = {}): Bond => ({
  id: "b1",
  name: "Buono fruttifero postale",
  capital: 2000,
  subscribedAt: "2020-06-10",
  maturityYears: 20,
  grossRate: 1.25,
  manualValue: null,
  updatedAt: "2026-12-01T00:00:00Z",
  ...extra,
});

describe("buoni fruttiferi", () => {
  it("stima dal tasso: valore di oggi, netto e data a scadenza", () => {
    const v = valueBond(bfp(), now);
    expect(v.valueSource).toBe("stima");
    expect(v.yearsHeld).toBe(6);
    expect(v.value).toBeCloseTo(2135.42, 2);
    expect(v.maturityNet).toBe(2493.57);
    expect(v.maturityDate).toBe("2040-06-10");
    expect(v.looksLikeMaturity).toBe(false);
  });

  it("il valore a scadenza messo come valore di oggi si riconosce", () => {
    const v = valueBond(bfp({ manualValue: 2492.75 }), now);
    expect(v.valueSource).toBe("manuale");
    expect(v.value).toBe(2492.75);
    expect(v.looksLikeMaturity).toBe(true);
    // Un valore di oggi plausibile no, e nemmeno quello vicino alla scadenza
    expect(valueBond(bfp({ manualValue: 2140 }), now).looksLikeMaturity).toBe(false);
    expect(valueBond(bfp({ manualValue: 2470, subscribedAt: "2021-12-01" }), new Date("2040-06-01T00:00:00Z")).looksLikeMaturity).toBe(false);
  });

  it("dal valore a scadenza stima il valore di oggi col tasso implicito", () => {
    const v = valueBond(bfp({ grossRate: null, maturityValue: 2492.75 }), now);
    expect(v.valueSource).toBe("scadenza");
    expect(v.maturityNet).toBe(2492.75);
    expect(v.value).toBeGreaterThan(2130);
    expect(v.value).toBeLessThan(2140);
    // A scadenza passata vale quello
    expect(valueBond(bfp({ grossRate: null, maturityValue: 2492.75 }), new Date("2041-01-01T00:00:00Z")).value).toBeCloseTo(2492.75, 2);
  });

  it("senza tasso né valore a scadenza vale il nominale", () => {
    const v = valueBond(bfp({ grossRate: null }), now);
    expect(v).toMatchObject({ valueSource: "nominale", value: 2000, maturityNet: null });
  });
});
