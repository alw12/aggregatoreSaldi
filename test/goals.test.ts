import { describe, expect, it } from "vitest";
import { goalProgress, type Goal } from "@/lib/goals";

const g = (p: Partial<Goal>): Goal => ({ id: "x", name: "Fondo emergenza", target: 6000, deadline: "2027-12", link: { kind: "manual" }, saved: 0, monthly: null, note: null, updatedAt: "", ...p });

describe("obiettivi", () => {
  it("quota, mancante, al mese per la scadenza", () => {
    const p = goalProgress(g({}), 1200, null, "2026-12-06");
    expect(p).toMatchObject({ share: 0.2, remaining: 4800, reached: false, monthsLeft: 12, needed: 400, pace: null, eta: null, onTrack: null });
  });
  it("al ritmo indicato: quando ci arrivi e se sei in tempo", () => {
    expect(goalProgress(g({ monthly: 300 }), 1200, 500, "2026-12-06")).toMatchObject({ pace: 300, paceSource: "goal", eta: "2028-04", onTrack: false });
    expect(goalProgress(g({}), 1200, 500, "2026-12-06")).toMatchObject({ pace: 500, paceSource: "average", eta: "2027-10", onTrack: true });
  });
  it("raggiunto", () => {
    expect(goalProgress(g({}), 6500, null, "2026-12-06")).toMatchObject({ share: 1, remaining: 0, reached: true, needed: 0, onTrack: true, eta: "2026-12" });
  });
  it("scadenza passata o questo mese: tutto il mancante subito", () => {
    expect(goalProgress(g({ deadline: "2026-10" }), 5000, null, "2026-12-06")).toMatchObject({ monthsLeft: 0, needed: 1000 });
  });
  it("senza scadenza; risparmio medio negativo non conta", () => {
    expect(goalProgress(g({ deadline: null }), 0, -200, "2026-12-06")).toMatchObject({ monthsLeft: null, needed: null, pace: null, onTrack: null });
  });
});
