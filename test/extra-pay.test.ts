import { describe, expect, it } from "vitest";
import { forecastMonth } from "@/lib/budget";
import { extraPayByPeriod } from "@/lib/extra-pay";
import { averageMonth, monthlyFlows, type Movement } from "@/lib/flows";
import { forecastBalance } from "@/lib/forecast";
import { nextSalary } from "@/lib/next-pay";
import { payPeriod } from "@/lib/pay-period";

let n = 0;
const mv = (date: string, amount: number, party: string, kind: Movement["kind"] = amount >= 0 ? "in" : "out"): Movement => ({ id: String(n++), date, amount, currency: "EUR", party, account: "A", kind });
const PAY = "STIPENDIO/PENSIONE da Ditta Prova";
const B27 = { startDay: 27, startWeekend: true };

// La banca scrive la tredicesima del 15 dicembre come uno stipendio qualunque
const moves = [
  mv("2026-08-20", -10, "Conad"),
  mv("2026-09-25", 1000, PAY), mv("2026-10-10", -100, "Broker", "invest"),
  mv("2026-10-27", 1000, PAY), mv("2026-11-10", -100, "Broker", "invest"),
  mv("2026-11-27", 1000, PAY), mv("2026-12-15", 800, PAY), mv("2026-12-22", -700, "Broker", "invest"),
  mv("2026-12-24", 1000, PAY),
];
const p = payPeriod(B27, moves);

describe("mensilità in più fuori dalle medie", () => {
  it("riconosce la tredicesima anche senza il nome, nei mesi dei conti e in quelli del calendario", () => {
    expect([...extraPayByPeriod(moves, p)]).toEqual([["2026-12", 800]]);
    expect([...extraPayByPeriod(moves)]).toEqual([["2026-12", 800]]);
  });

  it("riconosce quella dichiarata; chi è pagato ogni due settimane non ne ha", () => {
    expect([...extraPayByPeriod([mv("2026-12-15", 800, "Tredicesima Ditta Prova")])]).toEqual([["2026-12", 800]]);
    const biweekly = ["09", "10", "11"].flatMap((m) => [mv(`2026-${m}-10`, 700, PAY), mv(`2026-${m}-24`, 700, PAY)]);
    expect(extraPayByPeriod(biweekly).size).toBe(0);
  });

  it("gennaio non aspetta la tredicesima, né il risparmio fatto con quella", () => {
    const f = forecastMonth(moves, "2026-12-25", p);
    expect(f.income.expected).toBeCloseTo(1000);
    expect(f.saved).toBeCloseTo(100);
  });

  it("a dicembre la tredicesima già arrivata si somma allo stipendio che manca", () => {
    const f = forecastMonth(moves.filter((m) => m.date <= "2026-12-16"), "2026-12-16");
    expect(f.income).toEqual({ sofar: 800, expected: 800 + 1000 });
  });

  it("il mese di sempre: entrate e risparmio senza dicembre; la media semplice resta com'era", () => {
    const flows = monthlyFlows(moves, p);
    expect(averageMonth(flows, "2027-01", true)).toMatchObject({ income: 1000, saved: 100, months: 3 });
    expect(averageMonth(flows, "2027-01")!.income).toBeCloseTo(3800 / 3);
  });

  it("dopo la tredicesima del 15 il prossimo stipendio è quello del 24, non gennaio", () => {
    const at16 = moves.filter((m) => m.date <= "2026-12-16");
    expect(nextSalary(at16, "2026-12-16")).toMatchObject({ date: "2026-12-24", amount: 1000 });
    const f = forecastBalance({ start: 0, today: "2026-12-16", moves: at16, cards: [], manual: [] });
    expect(f.events.filter((e) => e.kind === "stipendio").map((e) => [e.date, e.amount])).toEqual([["2026-12-24", 1000]]);
  });

  describe("dicembre dell'anno dopo: tredicesima più stipendio", () => {
    const y27 = [...moves, ...["01-27", "02-26", "03-25", "04-27", "05-27", "06-25", "07-27", "08-27", "09-27", "10-27", "11-26"].map((d) => mv(`2027-${d}`, 1000, PAY))];
    const p27 = payPeriod(B27, y27);

    it("Budget la aspetta già a inizio mese, una volta sola", () => {
      expect(forecastMonth(y27, "2027-12-02", p27).income.expected).toBeCloseTo(1800);
      const paid = [...y27, mv("2027-12-15", 820, PAY)];
      expect(forecastMonth(paid, "2027-12-16", payPeriod(B27, paid)).income.expected).toBeCloseTo(1820);
      expect(forecastMonth(y27, "2027-11-02", p27).income.expected).toBeCloseTo(1000);
    });

    it("il Saldo previsto la somma allo stipendio, e non la ripete se è già arrivata", () => {
      const pay = (ms: Movement[], today: string) => forecastBalance({ start: 0, today, moves: ms, cards: [], manual: [] }).events.filter((e) => e.kind === "stipendio").map((e) => [e.label, e.amount]);
      expect(pay(y27, "2027-12-02")).toEqual([["Stipendio e tredicesima", 1800]]);
      expect(pay([...y27, mv("2027-12-15", 820, PAY)], "2027-12-16")).toEqual([["Stipendio", 1000]]);
    });
  });
});
