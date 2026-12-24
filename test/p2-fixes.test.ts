import { describe, expect, it } from "vitest";
import type { Movement } from "@/lib/flows";
import { adjustMoves, TWO_TAG } from "@/lib/analysis";
import { categorize } from "@/lib/categories";
import { findOddities } from "@/lib/anomalies";
import { carCost, EMPTY_CAR } from "@/lib/car";
import { bankCosts } from "@/lib/bank-costs";
import { creditDates, nextCreditDate } from "@/lib/meal-wallet";
import { fundView, yearlyExtra } from "@/lib/pension-calc";
import { projectPension } from "@/lib/pension-projection";
import { grossLooksDoubled, type Payslip } from "@/lib/payslip";
import { healthScore, type HealthInput } from "@/lib/health";
import { changedInstallment, installmentDebits } from "@/lib/loan-payments";

let n = 0;
const mv = (date: string, amount: number, party: string, extra: Partial<Movement> = {}): Movement => ({ id: `p${n++}`, date, amount, currency: "EUR", party, account: "Banca Uno, Conto", kind: amount > 0 ? "in" : "out", ...extra });

describe("etichette e categorie", () => {
  const m = mv("2026-11-10", -90, "NEGOZIO SCONOSCIUTO");
  it("la categoria dell'etichetta vale per il movimento, anche contro la regola del negozio", () => {
    const [x] = adjustMoves([m], [], new Map([[m.id, ["Lavori"]]]), [], { lavori: "casa" });
    expect(categorize(m)).toBe("altro");
    expect(categorize(x, { rules: { "negozio sconosciuto": "shopping" } })).toBe("casa");
  });
  it("l'etichetta auto entra nel costo dell'auto", () => {
    const [x] = adjustMoves([m], [], new Map([[m.id, ["Auto"]]]));
    const old = mv("2026-08-01", -1, "X");
    const c = carCost([old, x], "2026-12-20", EMPTY_CAR, null);
    expect(c.lines.map((l) => l.part)).toEqual(["altro"]);
  });
  it("due addebiti uguali: con etichette diverse o confermati non sono un doppione", () => {
    const a = mv("2026-12-10", -50, "SCARPE SRL"), b = mv("2026-12-10", -50, "SCARPE SRL");
    const odd = (tags: Map<string, string[]>) => findOddities(adjustMoves([a, b], [], tags), "2026-12-11").filter((x) => x.kind === "doppio").length;
    expect(odd(new Map())).toBe(1);
    expect(odd(new Map([[a.id, ["Regali"]], [b.id, ["Casa"]]]))).toBe(0);
    expect(odd(new Map([[b.id, [TWO_TAG]]]))).toBe(0);
    expect(odd(new Map([[a.id, ["Viaggio"]], [b.id, ["Viaggio"]]]))).toBe(1);
  });
});

describe("rata che cambia", () => {
  const past = [mv("2026-10-05", -200, "FINANZIARIA ESEMPIO"), mv("2026-11-05", -200, "FINANZIARIA ESEMPIO")];
  it("la stessa controparte con pochi euro in più è la rata, un altro negozio no", () => {
    const all = [...past, mv("2026-12-05", -205, "FINANZIARIA ESEMPIO"), mv("2026-12-06", -203, "NEGOZIO")];
    expect(installmentDebits(all, 200)).toHaveLength(3);
    expect(changedInstallment(all, 200)).toEqual({ amount: 205, date: "2026-12-05" });
    expect(changedInstallment(past, 200)).toBeNull();
  });
});

describe("costo dei conti", () => {
  const fee = ["2026-10-31", "2026-11-30"].map((d) => mv(d, -1, "CANONE CONTO", { account: "Vecchia, Conto" }));
  const canone = (extra: Movement[]) => bankCosts([mv("2026-10-01", -5, "SPESA", { account: "Nuova, Conto" }), ...fee, ...extra], "2026-12-01", ["Vecchia", "Nuova"]).suggestions.filter((s) => s.item === "canone");
  it("non propone di chiudere per pochi euro il conto con stipendio e rata", () => {
    expect(canone([])).toHaveLength(1);
    expect(canone([mv("2026-11-27", 1500, "STIPENDIO NOVEMBRE", { account: "Vecchia, Conto" })])).toHaveLength(0);
  });
});

describe("buoni pasto", () => {
  it("arrivano il giorno lavorativo prima, come lo stipendio", () => {
    // 27 dicembre 2026 è domenica, 26 e 25 festa
    expect(nextCreditDate({ day: 27 }, "2026-12-20")).toBe("2026-12-24");
    expect(nextCreditDate({ day: 27 }, "2026-12-24")).toBe("2027-01-27");
    expect(creditDates({ day: 27, since: "2026-12-01" }, "2026-12-24")).toEqual(["2026-12-24"]);
  });
});

describe("fondo pensione dai cedolini", () => {
  const slip = (month: string, extra: Payslip["extra"], payDate: string, you: number) => ({ month, extra, payDate, pensionEmployee: you, pensionDeductible: you, tfrToFund: false, tfrMonth: null, net: 1000 }) as Payslip;
  const fund = { id: "f", name: "Fondo", value: 1000, contributed: 900, monthly: 100, asOf: "2026-11-30", note: null, updatedAt: "2026-11-30T00:00:00Z" };
  const slips = [slip("2026-11", null, "2026-11-27", 100), slip("2026-12", "tredicesima", "2026-12-15", 80), slip("2026-12", null, "2026-12-24", 100)];
  it("somma i versamenti dei cedolini usciti dopo il valore, tredicesima compresa, e li dice in arrivo", () => {
    expect(fundView(fund, "2026-12-24", slips)).toMatchObject({ pending: 180, current: 1180, paid: 1080 });
    expect(fundView(fund, "2026-12-24")).toMatchObject({ pending: 0, current: 1000 });
    // Passato un mese senza un cedolino nuovo, quello che manca si stima come prima
    expect(fundView(fund, "2027-01-31", slips)).toMatchObject({ pending: 180, payments: 1, current: 1280 });
  });
  it("la proiezione conta anche la tredicesima", () => {
    expect(yearlyExtra(slips, "2026-12-24")).toBe(80);
    const p = projectPension([fundView(fund, "2026-12-24", slips)], "2027-12", "2026-12-24")!;
    expect(p.paidIn).toBeCloseTo(1280, 5);
  });
});

describe("cedolino da ricontrollare", () => {
  it("lordo circa doppio di imponibile più contributi", () => {
    const p = { gross: 4000, taxable: 1850, inps: 150, pensionEmployee: 20, extra: null } as Payslip;
    expect(grossLooksDoubled(p)).toBe(true);
    expect(grossLooksDoubled({ ...p, gross: 2150 })).toBe(false);
    expect(grossLooksDoubled({ ...p, taxable: null })).toBe(false);
  });
});

describe("salute: consigli raggiungibili", () => {
  const i: HealthInput = { runwayMonths: 2, monthlySpending: 1500, income: 1800, savingsRate: 0.12, installments: 150, debtRate: 9, hasDebts: true, netWorth: 3000, netWorthWithAssets: 3000, hasPension: true };
  it("quando nessun passo da solo è alla portata, propone piccoli passi insieme", () => {
    const h = healthScore(i);
    expect(h.next).toEqual([]);
    expect(h.plan!.steps.length).toBeGreaterThan(1);
  });
  it("con un passo che basta non serve il piano", () => {
    const h = healthScore({ ...i, savingsRate: 0.05, runwayMonths: 1, netWorth: -2000, netWorthWithAssets: 6000, debtRate: 15, installments: 280 });
    expect(h.next.length).toBeGreaterThan(0);
    expect(h.plan).toBeNull();
  });
});
