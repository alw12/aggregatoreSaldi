import { describe, expect, it } from "vitest";
import { monthlyFlows, type Movement } from "@/lib/flows";
import { payPeriod } from "@/lib/pay-period";
import { periodEnd, periodOf, periodStart } from "@/lib/period";

let n = 0;
const mv = (date: string, amount: number, party: string): Movement => ({ id: String(n++), date, amount, currency: "EUR", party, account: "A", kind: amount >= 0 ? "in" : "out" });
const B27 = { startDay: 27, startWeekend: true };
const PAY = "STIPENDIO/PENSIONE da Ditta Prova";

describe("mese dei conti dallo stipendio vero", () => {
  const moves = [mv("2026-11-27", 1000, PAY), mv("2026-12-05", -300, "Conad"), mv("2026-12-15", 900, PAY), mv("2026-12-24", 1000, PAY)];

  it("lo stipendio in anticipo per le feste apre il mese dopo, la tredicesima no", () => {
    const p = payPeriod(B27, moves);
    expect(periodStart("2026-12", p)).toBe("2026-11-27");
    expect(periodEnd("2026-12", p)).toBe("2026-12-23");
    expect(periodOf("2026-12-24", p)).toBe("2027-01");
    expect(monthlyFlows(moves, p).map((f) => [f.month, f.income])).toEqual([["2026-12", 1900], ["2027-01", 1000]]);
  });

  it("vale il giorno dell'accredito, anche un giorno prima o dopo il previsto", () => {
    const p = payPeriod(B27, [mv("2026-10-26", 1000, PAY), mv("2026-11-30", 1000, PAY), mv("2026-12-23", 1000, PAY)]);
    expect(periodStart("2026-11", p)).toBe("2026-10-26");
    expect(periodStart("2026-12", p)).toBe("2026-11-30");
    expect(periodOf("2026-11-29", p)).toBe("2026-11");
    expect(periodStart("2027-01", p)).toBe("2026-12-23");
  });

  it("una tredicesima dichiarata o un bonifico qualunque vicino al giorno non spostano niente", () => {
    const p = payPeriod(B27, [mv("2026-12-22", 900, "Tredicesima Ditta Prova"), mv("2026-12-23", 700, "Vendita bici")]);
    expect(periodStart("2027-01", p)).toBe("2026-12-24");
  });

  it("senza l'opzione resta il giorno scelto", () => {
    expect(periodStart("2027-01", payPeriod({ startDay: 27 }, moves))).toBe("2026-12-27");
    expect(payPeriod({ startDay: 1 }, moves).start).toBe(1);
  });
});
