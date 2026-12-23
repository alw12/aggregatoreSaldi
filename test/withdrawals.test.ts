import { describe, expect, it } from "vitest";
import { cashToAdd, dueWithdrawals, isWithdrawal, markWithdrawals } from "@/lib/withdrawals";
import type { Movement } from "@/lib/flows";

const m = (party: string, date = "2026-12-10", amount = -50, extra: Partial<Movement> = {}): Movement => ({ id: Math.random().toString(), date, amount, currency: "EUR", party, account: "A", kind: "out", info: {}, ...extra });
const cfg = { account: "c", since: "2026-12-05" };

describe("prelievi", () => {
  it("li riconosce, senza confonderli con commissioni e con ATM Milano", () => {
    expect(isWithdrawal(m("PRELIEVO BANCOMAT 10/12/2026"))).toBe(true);
    expect(isWithdrawal(m("Cash withdrawal at Intesa"))).toBe(true);
    expect(isWithdrawal(m("Sportello", undefined, undefined, { info: { mcc: "6011" } }))).toBe(true);
    for (const p of ["Commissioni prelievo", "ATM Milano biglietti", "Bar Centrale"]) expect(isWithdrawal(m(p)), p).toBe(false);
    expect(isWithdrawal(m("ATM", undefined, undefined, { info: { mcc: "4111" } }))).toBe(false);
  });
  it("da quando è acceso sono giroconti, prima restano spese", () => {
    const out = markWithdrawals([m("Prelievo", "2026-12-04"), m("Prelievo", "2026-12-05")], cfg);
    expect(out.map((x) => x.kind)).toEqual(["out", "internal"]);
    expect(markWithdrawals([m("Prelievo")], null)[0].kind).toBe("out");
  });
  it("conta una volta anche se la banca cambia id, e due prelievi uguali restano due", () => {
    const read = () => markWithdrawals([m("Prelievo"), m("Prelievo")], cfg);
    const due = dueWithdrawals(read(), cfg, {});
    expect(due).toHaveLength(2);
    expect(dueWithdrawals(read(), cfg, Object.fromEntries(due.map((d) => [d.key, 1])))).toEqual([]);
  });
  it("salta quelli in attesa e quelli di prima dell'ultimo conteggio", () => {
    expect(dueWithdrawals(markWithdrawals([m("Prelievo", undefined, undefined, { info: { pending: true } })], cfg), cfg, {})).toEqual([]);
    const due = [{ key: "a", day: "2026-12-08", amount: 50 }, { key: "b", day: "2026-12-10", amount: 20 }];
    expect(cashToAdd(due, "2026-12-08")).toBe(20);
    expect(cashToAdd(due, "2026-12-10")).toBe(0);
    expect(cashToAdd(due, null)).toBe(70);
  });
});
