import { describe, expect, it } from "vitest";
import {
  amortization,
  compareAlternatives,
  compareSentence,
  debtOwed,
  dueDate,
  insuranceRefund,
  loanCosts,
  loanStatus,
  pmt,
  prepaymentPenalty,
  rate,
  simulatePrepayment,
  solveRate,
  validateContract,
  type LoanContract,
} from "@/lib/loan";

/** Un contratto inventato; i valori attesi sono calcolati a parte, non presi dal codice. */
const prestito: LoanContract = {
  capital: 8000,
  months: 48,
  installment: 215,
  collectionFee: 4,
  firstDue: "2025-01-30",
  dueDay: 30,
  declaredTaeg: null,
  insurancePremium: 480,
  insuranceFee: 200,
  insuranceRefundCost: 30,
};

describe("tassi", () => {
  it("rate() ritrova il tasso di una rata calcolata con pmt()", () => {
    const r = 0.011;
    expect(rate(48, pmt(r, 48, 10_000), 10_000)).toBeCloseTo(r, 10);
    expect(rate(12, 100, 1200)).toBeCloseTo(0, 10);
  });

  it("tasso nullo se si restituisce meno del capitale", () => {
    expect(rate(10, 50, 1000)).toBeNull();
    expect(solveRate(0, [1])).toBeNull();
  });

  it("prestito: TAN, TAEG sulla rata, TAEG con le spese e costo reale senza la polizza", () => {
    const c = loanCosts(prestito)!;
    expect(c.tan).toBeCloseTo(13.1, 1);
    expect(Math.abs(c.tan - 13.1)).toBeLessThan(0.05);
    expect(Math.abs(c.taegBase - 13.91)).toBeLessThan(0.05);
    expect(Math.abs(c.taeg - 15.04)).toBeLessThan(0.05);
    expect(Math.abs(c.realCost! - 18.99)).toBeLessThan(0.05);
    expect(c.declaredTaeg).toBeNull();
    expect(c.mismatch).toBe(false);
  });

  it("segnala un TAEG dichiarato lontano più di mezzo punto da quello calcolato", () => {
    expect(loanCosts({ ...prestito, declaredTaeg: 15.5 })!.mismatch).toBe(false);
    const off = loanCosts({ ...prestito, declaredTaeg: 14.3 })!;
    expect(off.mismatch).toBe(true);
    expect(off.gap!).toBeCloseTo(0.74, 1);
  });
});

describe("piano d'ammortamento", () => {
  const plan = amortization(prestito);

  it("48 rate dal 30 gennaio 2025 al 30 dicembre 2028, l'ultima chiude il debito", () => {
    expect(plan).toHaveLength(48);
    expect(plan[0].date).toBe("2025-01-30");
    expect(plan[1].date).toBe("2025-02-28"); // febbraio: fine mese
    expect(plan.at(-1)!.date).toBe("2028-12-30");
    expect(plan.at(-1)!.balance).toBe(0);
    expect(Math.abs(plan.at(-1)!.installment - 215)).toBeLessThan(0.1);
    const principal = plan.reduce((s, p) => s + p.principal, 0);
    expect(principal).toBeCloseTo(8000, 2);
  });

  it("ogni rata è quota capitale + interessi, più le spese d'incasso", () => {
    const first = plan[0];
    expect(first.interest).toBeCloseTo(8000 * (13.095663 / 1200), 1);
    expect(first.principal + first.interest).toBeCloseTo(215, 2);
    expect(first.total).toBeCloseTo(219, 2);
  });

  it("le date seguono il giorno di addebito", () => {
    expect(dueDate({ firstDue: "2025-01-31" }, 2)).toBe("2025-02-28");
    expect(dueDate({ firstDue: "2025-01-15", dueDay: 5 }, 13)).toBe("2026-01-05");
  });
});

describe("stato a oggi", () => {
  it("prestito dopo 23 rate (dicembre 2026): capitale residuo, rate e somma delle rate che restano", () => {
    const s = loanStatus(prestito, "2026-12-12");
    expect(s.paid).toBe(23);
    expect(s.left).toBe(25);
    expect(Math.abs(s.capitalLeft - 4681.97)).toBeLessThan(0.05);
    expect(Math.abs(s.installmentsLeft - 5475)).toBeLessThan(0.05);
    expect(s.nextDue).toBe("2026-12-30");
    expect(s.lastDue).toBe("2028-12-30");
    // Interessi che restano = rate che restano − capitale − spese
    expect(s.interestLeft).toBeCloseTo(s.installmentsLeft - s.capitalLeft - s.feesLeft, 1);
  });

  it("il giorno della rata, la rata conta come pagata", () => {
    expect(loanStatus(prestito, "2026-11-30").paid).toBe(23);
    expect(loanStatus(prestito, "2026-11-29").paid).toBe(22);
    expect(loanStatus(prestito, "2024-12-21")).toMatchObject({ paid: 0, left: 48, capitalLeft: 8000 });
  });

  it("un'estinzione parziale già fatta riduce capitale e piano", () => {
    const withPre: LoanContract = { ...prestito, prepayments: [{ date: "2026-12-01", amount: 2000, mode: "durata" }] };
    const s = loanStatus(withPre, "2026-12-12");
    expect(s.capitalLeft).toBeCloseTo(2681.97, 0);
    expect(s.left).toBeLessThan(25);
  });
});

describe("estinzione anticipata", () => {
  it("penale: niente fino a 10.000 € in 12 mesi, poi 1% o 0,5%, mai oltre gli interessi che restano", () => {
    const base = { repaid12m: 0, interestLeft: 1000, full: false, capitalLeft: 20_000 };
    expect(prepaymentPenalty({ ...base, amount: 5000, monthsLeft: 30 })).toBe(0);
    expect(prepaymentPenalty({ ...base, amount: 5000, repaid12m: 6000, monthsLeft: 30 })).toBe(50);
    expect(prepaymentPenalty({ ...base, amount: 12_000, monthsLeft: 10 })).toBe(60);
    expect(prepaymentPenalty({ ...base, amount: 12_000, monthsLeft: 30, interestLeft: 80 })).toBe(80);
    // Estinzione totale con un residuo fino a 10.000 €: mai penale
    expect(prepaymentPenalty({ ...base, amount: 9000, repaid12m: 5000, monthsLeft: 30, full: true, capitalLeft: 9000 })).toBe(0);
  });

  it("rimborso della polizza: pro rata dei mesi che restano, meno le spese", () => {
    expect(insuranceRefund(prestito, 25, 1)).toBeCloseTo(480 * (25 / 48) - 30, 2);
    expect(insuranceRefund(prestito, 25, 0.5)).toBeCloseTo(480 * (25 / 48) * 0.5 - 30, 2);
    expect(insuranceRefund({ ...prestito, insurancePremium: null }, 25, 1)).toBe(0);
    expect(insuranceRefund(prestito, 2, 0.01)).toBe(0);
  });

  it("estinguere tutto prestito oggi: niente penale, rimborso della polizza, tutte le rate in meno", () => {
    const s = simulatePrepayment(prestito, 100_000, "2026-12-12", "durata")!;
    expect(s.full).toBe(true);
    expect(Math.abs(s.amount - 4681.97)).toBeLessThan(0.05);
    expect(s.penalty).toBe(0);
    expect(s.installmentsSaved).toBe(25);
    expect(s.newEnd).toBeNull();
    expect(s.feesSaved).toBeCloseTo(100, 2);
    expect(s.insuranceRefund).toBeCloseTo(220, 2);
    expect(s.interestSaved).toBeCloseTo(5475 - 4681.97 - 100, 0);
    // Il rendimento è almeno il TAEG con le spese: in più c'è il rimborso della polizza
    expect(s.annualReturn!).toBeGreaterThan(15);
  });

  it("ridurre la durata o la rata con 2.000 €", () => {
    const d = simulatePrepayment(prestito, 2000, "2026-12-12", "durata")!;
    const r = simulatePrepayment(prestito, 2000, "2026-12-12", "rata")!;
    expect(d.installmentsSaved).toBeGreaterThan(5);
    expect(d.newEnd! < "2028-12-30").toBe(true);
    expect(d.newInstallment).toBeNull();
    expect(r.installmentsSaved).toBe(0);
    expect(r.newEnd).toBe("2028-12-30");
    expect(r.newInstallment!).toBeLessThan(215);
    expect(r.newInstallment!).toBeCloseTo(pmt(loanCosts(prestito)!.monthlyRate, 25, 2681.97), 0);
    // Accorciare risparmia più interessi e anche le spese d'incasso
    expect(d.interestSaved).toBeGreaterThan(r.interestSaved);
    expect(d.feesSaved).toBeGreaterThan(0);
    expect(r.feesSaved).toBe(0);
    // Senza polizza il rendimento è il TAEG sulla rata (riduci rata) e più alto riducendo la durata (spese evitate)
    const noIns = { ...prestito, insurancePremium: null };
    const r0 = simulatePrepayment(noIns, 2000, "2026-12-12", "rata")!;
    const d0 = simulatePrepayment(noIns, 2000, "2026-12-12", "durata")!;
    expect(Math.abs(r0.annualReturn! - 13.91)).toBeLessThan(0.1);
    expect(d0.annualReturn!).toBeGreaterThan(r0.annualReturn!);
    // Il rimborso pro quota della polizza alza il rendimento
    expect(r.insuranceRefund).toBeGreaterThan(0);
    expect(r.annualReturn!).toBeGreaterThan(r0.annualReturn!);
  });

  it("niente da simulare a prestito finito o con importo nullo", () => {
    expect(simulatePrepayment(prestito, 1000, "2029-01-01", "rata")).toBeNull();
    expect(simulatePrepayment(prestito, 0, "2026-12-12", "rata")).toBeNull();
  });
});

describe("estinguere o investire", () => {
  it("le alternative al netto delle tasse e la frase", () => {
    const cmp = compareAlternatives(15.04);
    expect(cmp.map((c) => c.net)).toEqual([1.48, 2.19, 4.44]);
    expect(cmp.every((c) => !c.better)).toBe(true);
    expect(compareSentence(15.04, cmp)).toContain("rende 15,0% l'anno, garantito");
    const low = compareAlternatives(3);
    expect(compareSentence(3, low)).toContain("potrebbe");
    expect(compareSentence(1, compareAlternatives(1))).toContain("conviene tenere i soldi lì");
  });
});

describe("dati del contratto", () => {
  it("controlli", () => {
    expect(validateContract(prestito)).toBeNull();
    expect(validateContract({ ...prestito, months: 0 })).toMatch(/Durata/);
    expect(validateContract({ ...prestito, installment: 100 })).toMatch(/capitale/);
    expect(validateContract({ ...prestito, firstDue: "30/01/2025" })).toMatch(/prima rata/);
  });
});

describe("peso nel patrimonio netto", () => {
  it("con il contratto il capitale residuo, senza l'importo scritto, saldato zero", () => {
    expect(Math.abs(debtOwed({ amount: 5475.4, loan: prestito }, "2026-12-12") - 4681.97)).toBeLessThan(0.05);
    expect(debtOwed({ amount: 500 }, "2026-12-12")).toBe(500);
    expect(debtOwed({ amount: 0, loan: prestito }, "2026-12-12")).toBe(0);
    // Contratto incompleto: vale l'importo scritto
    expect(debtOwed({ amount: 5475.4, loan: { ...prestito, months: 0 } }, "2026-12-12")).toBe(5475.4);
  });
});
