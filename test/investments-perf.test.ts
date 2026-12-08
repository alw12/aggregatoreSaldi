import { describe, expect, it } from "vitest";
import { annualized, groupPerformance, performance, yearsBetween, type InvRow } from "@/lib/investments";

const row = (name: string, type: string, value: number | null, cost: number | null, brokers: string[] = []): InvRow => ({ key: name, name, type, where: "", value, cost, brokers });
const rows = [
  row("ACWI", "Azioni", 268.96, 259.75, ["Trade Republic"]),
  row("Small Cap", "Azioni", 48.15, 49.06, ["Trade Republic", "Scalable Capital"]),
  row("Bitcoin", "Crypto", 8.71, 13.49, ["Trade Republic"]),
  row("Senza carico", "Azioni", 100, null, ["Scalable Capital"]),
  row("Senza prezzo", "Oro", null, 30, ["Scalable Capital"]),
];

describe("rendimento", () => {
  it("per posizione: solo con valore e versato, dalla migliore in percentuale", () => {
    const p = performance(rows);
    expect(p.map((r) => r.name)).toEqual(["ACWI", "Small Cap", "Bitcoin"]);
    expect(p[0].gain).toBeCloseTo(9.21, 2);
    expect(p[2].pct).toBeCloseTo(8.71 / 13.49 - 1, 6);
  });

  it("per gruppo: una posizione su due broker si divide a metà, il guadagno solo dove il versato è noto", () => {
    const byBroker = groupPerformance(rows, (r) => r.brokers ?? []);
    const tr = byBroker.find((g) => g.key === "Trade Republic")!;
    expect(tr.value).toBeCloseTo(268.96 + 48.15 / 2 + 8.71, 6);
    expect(tr.cost).toBeCloseTo(259.75 + 49.06 / 2 + 13.49, 6);
    const sc = byBroker.find((g) => g.key === "Scalable Capital")!;
    expect(sc.value).toBeCloseTo(48.15 / 2 + 100, 6);
    expect(sc.gain).toBeCloseTo((48.15 - 49.06) / 2, 6);
    expect(byBroker[0].key).toBe("Trade Republic");
  });

  it("per tipo: senza nessun versato noto niente guadagno", () => {
    const oro = groupPerformance(rows, (r) => [r.type]).find((g) => g.key === "Oro")!;
    expect(oro).toMatchObject({ value: 0, cost: null, gain: null, pct: null, count: 1 });
  });

  it("rendimento annuo composto", () => {
    expect(annualized(2492.75, 2000, 6)).toBeCloseTo((2492.75 / 2000) ** (1 / 6) - 1, 10);
    expect(annualized(110, 100, 0.1)).toBeNull();
    expect(yearsBetween("2020-06-10", "2026-06-10")).toBeCloseTo(6, 2);
  });
});
