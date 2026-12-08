import { describe, expect, it } from "vitest";
import type { Movement } from "@/lib/flows";
import type { Overview } from "@/lib/overview";
import { liquidAccounts, overviewRunway, runwayFunds, runwayOn } from "@/lib/runway-funds";

const out = (date: string, amount: number): Movement => ({ id: `${date}${amount}`, date, amount: -amount, currency: "EUR", party: "Spesa", account: "BBVA, Conto", kind: "out" });
// Tre mesi interi da 1.000 € di spese, letti da settembre
const moves = ["2026-09", "2026-10", "2026-11"].flatMap((m) => [out(`${m}-01`, 400), out(`${m}-15`, 600)]);
const today = "2026-12-08";

const o = {
  banks: [
    { bank: "BBVA", accounts: [{ uid: "bbva", label: "Conto", currency: "EUR", amount: 1200 }] },
    { bank: "Revolut", accounts: [{ uid: "rev", label: "Emergenze", currency: "EUR", amount: 3000 }, { uid: "usd", label: "USD", currency: "USD", amount: 50 }, { uid: "x", label: "Non letto", currency: "EUR", amount: null }] },
  ],
  manual: [{ id: "c", name: "Contanti", currency: "EUR", amount: 100 }],
  moves,
  totals: { cash: 4300, cards: 300 },
  budget: { goal: null, limits: {} },
} as unknown as Overview;

describe("autonomia sul conto emergenze", () => {
  it("i conti in euro con un saldo", () => {
    expect(liquidAccounts(o).map((a) => [a.id, a.name, a.amount])).toEqual([
      ["bbva", "BBVA, Conto", 1200],
      ["rev", "Revolut, Emergenze", 3000],
      ["m:c", "Contanti", 100],
    ]);
  });

  it("senza scelta: tutta la liquidità meno le carte", () => {
    const r = overviewRunway(o, today);
    expect(r).toMatchObject({ available: 4000, monthly: 1000, months: 4, account: null, missing: false });
  });

  it("con il conto emergenze: solo il suo saldo, senza togliere le carte, sulle spese di tutti i conti", () => {
    const r = overviewRunway({ ...o, budget: { ...o.budget, runwayAccount: "rev" } } as Overview, today);
    expect(r).toMatchObject({ available: 3000, monthly: 1000, months: 3, missing: false });
    expect(r?.account?.name).toBe("Revolut, Emergenze");
  });

  it("se il conto scelto non c'è più si torna alla liquidità e lo si dice", () => {
    const f = runwayFunds(liquidAccounts(o), 4300, 300, "chiuso");
    expect(f).toMatchObject({ cash: 4300, owed: 300, account: null, missing: true });
    expect(runwayOn(f, moves, today)?.missing).toBe(true);
  });
});
