import { describe, expect, it } from "vitest";
import type { Movement } from "@/lib/flows";
import { businessDay, isBankHoliday, nextInstallment, nextPayment, nextSalary, usualDay } from "@/lib/next-pay";

let n = 0;
const mv = (date: string, amount: number, party: string): Movement => ({
  id: `m${n++}`,
  date,
  amount,
  currency: "EUR",
  party,
  account: "BancoPosta, Conto",
  kind: amount >= 0 ? "in" : "out",
});

describe("prossimi pagamenti", () => {
  it("festivi e giorni lavorativi", () => {
    expect(isBankHoliday("2026-12-25")).toBe(true);
    expect(isBankHoliday("2026-12-27")).toBe(true); // domenica
    expect(isBankHoliday("2027-03-29")).toBe(true); // lunedì dell'Angelo 2027
    expect(isBankHoliday("2026-12-24")).toBe(false);
    expect(businessDay("2026-12-27", -1)).toBe("2026-12-24");
    expect(businessDay("2027-01-30", 1)).toBe("2027-02-01");
  });

  it("giorno abituale: il più frequente, anche se una volta è stato anticipato", () => {
    expect(usualDay(["2026-09-25", "2026-10-27", "2026-11-27"])).toBe(27);
  });

  it("stipendio del 27: a dicembre il 27 è domenica e il 25 Natale, arriva il 24", () => {
    const moves = [
      mv("2026-09-25", 1510.4, "STIPENDIO/PENSIONE Da AZIENDA ESEMPIO"),
      mv("2026-10-27", 1640.2, "STIPENDIO/PENSIONE Da AZIENDA ESEMPIO"),
      mv("2026-11-27", 1575.6, "STIPENDIO/PENSIONE Da AZIENDA ESEMPIO"),
      mv("2026-12-03", 45, "Anna"),
    ];
    expect(nextSalary(moves, "2026-12-14")).toEqual({ date: "2026-12-24", days: 10, amount: 1575.6, day: 27, seen: 3 });
  });

  it("rata del 30, anche quando l'importo cambia di poco; a febbraio l'ultimo giorno", () => {
    const moves = [
      mv("2026-09-30", -219, "RATA FINANZIAMENTO FINANZIARIA ESEMPIO S.P.A."),
      mv("2026-10-30", -219, "RATA FINANZIAMENTO FINANZIARIA ESEMPIO S.P.A."),
      mv("2026-11-30", -221.4, "RATA FINANZIAMENTO FINANZIARIA ESEMPIO S.P.A."),
      mv("2026-11-12", -279.9, "MediaWorld"),
    ];
    expect(nextInstallment(moves, 219, "2026-12-14", "Prestito Esempio")).toMatchObject({ date: "2026-12-30", days: 16, amount: 221.4 });
    expect(nextPayment(["2027-01-29"], "2027-02-10", 1)?.date).toBe("2027-03-01"); // 28 febbraio 2027 è domenica
  });

  it("in ritardo: giorni negativi; oltre 10 giorni non lo aspetta più", () => {
    expect(nextPayment(["2026-11-27"], "2026-12-28", -1)?.days).toBe(-4);
    expect(nextPayment(["2026-10-27"], "2026-12-28", -1)).toBeNull();
  });
});
