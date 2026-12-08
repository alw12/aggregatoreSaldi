import { describe, expect, it } from "vitest";
import type { Movement } from "@/lib/flows";
import { isFirstSubscriptionCharge, renewalOf, trialDeadline } from "@/lib/trial";

let n = 0;
const mv = (date: string, amount: number, party: string, extra: Partial<Movement> = {}): Movement => ({
  id: `acc:${String(n++).padStart(3, "0")}`,
  date,
  amount,
  currency: "EUR",
  party,
  account: "BBVA, Conto",
  kind: amount >= 0 ? "in" : "out",
  ...extra,
});

describe("prove gratuite", () => {
  it("primo addebito di un abbonamento", () => {
    const old = mv("2026-11-07", -12.99, "Netflix.com");
    const again = mv("2026-12-07", -12.99, "Netflix.com");
    const fresh = mv("2026-12-07", -9.99, "Disney Plus");
    const moves = [old, again, fresh, mv("2026-12-07", -20, "Esselunga")];
    expect(isFirstSubscriptionCharge(fresh, moves)).toBe(true);
    expect(isFirstSubscriptionCharge(again, moves)).toBe(false);
    expect(isFirstSubscriptionCharge(old, moves)).toBe(true);
    expect(isFirstSubscriptionCharge(moves[3], moves)).toBe(false);
  });

  it("rinnovo un mese dopo l'acquisto e promemoria 2 giorni prima", () => {
    expect(renewalOf(mv("2026-12-09", -9.99, "Disney Plus", { info: { opDate: "2026-12-07" } }))).toBe("2027-01-07");
    expect(renewalOf(mv("2027-01-31", -9.99, "Disney Plus"))).toBe("2027-02-28");
    const d = trialDeadline("Disney Plus", "2027-01-07", 9.994);
    expect(d).toMatchObject({ name: "Disdici Disney Plus", date: "2027-01-07", amount: 9.99, repeat: "none", remindDays: 2 });
  });
});
