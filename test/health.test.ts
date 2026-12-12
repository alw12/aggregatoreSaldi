import { describe, expect, it } from "vitest";
import { cleanWeights, CURVES, DEFAULT_WEIGHTS, healthScore, inverseCurve, onCurve, type HealthInput } from "@/lib/health";

// La situazione di dicembre 2026: 1 mese di autonomia, risparmio 5,4%, rata Compass sul reddito, prestito al 15,6%,
// patrimonio netto negativo senza i beni, fondo pensione aperto
const today: HealthInput = {
  runwayMonths: 1,
  monthlySpending: 1808.78,
  income: 1912.73,
  savingsRate: 103.95 / 1912.73,
  installments: 281.82,
  debtRate: 15.62,
  hasDebts: true,
  netWorth: -1680.81,
  netWorthWithAssets: 9279.19,
  hasPension: true,
};

describe("curve", () => {
  it("interpolazione e inversa", () => {
    expect(onCurve(CURVES.autonomia, 2)).toBeCloseTo(5.75, 5);
    expect(onCurve(CURVES.autonomia, 12)).toBe(10);
    expect(onCurve(CURVES.rata, 0.25)).toBeCloseTo(5, 5);
    expect(inverseCurve(CURVES.autonomia, 8)).toBe(3);
    expect(inverseCurve(CURVES.tasso, 5)).toBe(12);
    expect(inverseCurve(CURVES.autonomia, 11)).toBeNull();
  });
});

describe("voto della salute finanziaria", () => {
  it("il caso di oggi esce intorno a 5,5", () => {
    const h = healthScore(today);
    expect(h.score).toBeGreaterThanOrEqual(5);
    expect(h.score).toBeLessThanOrEqual(6);
    expect(h.score).toBeCloseTo(5.4, 1);
    const by = Object.fromEntries(h.parts.map((p) => [p.key, p.score]));
    expect(by.autonomia).toBe(3.5);
    expect(by.pensione).toBe(10);
    expect(by.rata).toBeGreaterThan(8);
    expect(by.tasso).toBeLessThan(3);
    // Senza il TAEG noto la componente non conta, e il voto resta lì
    const noRate = healthScore({ ...today, debtRate: null });
    expect(noRate.parts.find((p) => p.key === "tasso")!.weight).toBe(0);
    expect(Math.abs(noRate.score - 5.5)).toBeLessThan(0.3);
  });

  it("cosa ti porta al prossimo punto", () => {
    const h = healthScore(today);
    expect(h.nextScore).toBe(6);
    const auto = h.next.find((n) => n.key === "autonomia")!.text;
    expect(auto).toMatch(/Porta l’autonomia da 1,0 a \d,\d mesi: circa/);
    // Basta cambiare quella componente per arrivare al punto dopo
    const months = Number(auto.match(/a (\d+,\d) mesi/)![1].replace(",", "."));
    expect(healthScore({ ...today, runwayMonths: months + 0.05 }).score).toBeGreaterThanOrEqual(6);
    expect(h.next.some((n) => n.key === "risparmio")).toBe(true);
    expect(h.next.some((n) => n.key === "pensione")).toBe(false);
  });

  it("senza debiti le due componenti dei debiti sono piene; i pesi si configurano", () => {
    const free = healthScore({ ...today, hasDebts: false, installments: 0, debtRate: null });
    expect(free.parts.filter((p) => p.key === "rata" || p.key === "tasso").map((p) => p.score)).toEqual([10, 10]);
    const onlyPension = healthScore(today, { ...DEFAULT_WEIGHTS, autonomia: 0, risparmio: 0, rata: 0, tasso: 0, patrimonio: 0, pensione: 10 });
    expect(onlyPension.score).toBe(10);
    expect(onlyPension.nextScore).toBeNull();
    expect(cleanWeights({ autonomia: -1, risparmio: 40, x: 3 })).toEqual({ ...DEFAULT_WEIGHTS, risparmio: 40 });
  });

  it("una situazione solida prende un voto alto, una fragile uno basso", () => {
    const strong = healthScore({ ...today, runwayMonths: 6, savingsRate: 0.22, hasDebts: false, installments: 0, debtRate: null, netWorth: 40_000, netWorthWithAssets: 55_000 });
    expect(strong.score).toBeGreaterThan(9);
    const weak = healthScore({ ...today, runwayMonths: 0, savingsRate: -0.1, installments: 800, debtRate: 22, netWorth: -10_000, netWorthWithAssets: -5000, hasPension: false });
    expect(weak.score).toBeLessThan(2);
  });
});
