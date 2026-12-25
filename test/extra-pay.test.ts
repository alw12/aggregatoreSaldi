import { describe, expect, it } from "vitest";
import { forecastMonth } from "@/lib/budget";
import { extraPayByPeriod } from "@/lib/extra-pay";
import { averageMonth, monthlyFlows, type Movement } from "@/lib/flows";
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
});
