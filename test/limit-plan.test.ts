import { describe, expect, it } from "vitest";
import { applyLimits, keepGlide, suggestLimits } from "@/lib/limit-plan";
import type { Movement } from "@/lib/flows";

const m = (date: string, amount: number, party: string): Movement => ({ id: `${date}${party}${amount}`, date, amount: -amount, currency: "EUR", party, account: "A", kind: "out" });
const months = ["2026-09", "2026-10", "2026-11"];
const spent = (n: number) => [m("2026-09-01", 1, "Altro negozio"), ...months.map((x) => m(`${x}-10`, n, "Zalando"))];

describe("tetti realistici", () => {
  it("un tetto superato sempre diventa poco sotto la spesa abituale, e ricorda dove volevi arrivare", () => {
    const [s] = suggestLimits(spent(300), { goal: null, limits: { shopping: 60 } }, "2026-12-15");
    expect(s).toMatchObject({ key: "shopping", current: 60, proposed: 270, target: 60, reason: "troppo-basso" });
    const b = applyLimits({ goal: null, limits: { shopping: 60 } }, { shopping: 270 }, "2026-12");
    expect(b).toMatchObject({ limits: { shopping: 270 }, glide: { shopping: { target: 60, since: "2026-12" } } });
  });
  it("scende di un gradino al mese, solo se il mese scorso ha retto, e si ferma al traguardo", () => {
    const b = { goal: null, limits: { shopping: 270 }, glide: { shopping: { target: 260, since: "2026-11" } } };
    expect(suggestLimits(spent(265), b, "2026-12-15")[0]).toMatchObject({ reason: "scendi", proposed: 260, target: null });
    expect(suggestLimits(spent(280), b, "2026-12-15")).toEqual([]);
    expect(suggestLimits(spent(265), { ...b, glide: { shopping: { target: 260, since: "2026-12" } } }, "2026-12-15")).toEqual([]);
  });
  it("propone un tetto dove manca, non per rate e casa, e tace senza un mese intero", () => {
    expect(suggestLimits(spent(300), { goal: null, limits: {} }, "2026-12-15").map((x) => [x.key, x.reason])).toEqual([["shopping", "nuovo"]]);
    expect(suggestLimits(months.map((x) => m(`${x}-01`, 200, "Enel")), { goal: null, limits: {} }, "2026-12-15")).toEqual([]);
    expect(suggestLimits([m("2026-12-02", 300, "Zalando")], { goal: null, limits: {} }, "2026-12-15")).toEqual([]);
  });
  it("un tetto cambiato a mano dimentica il percorso, gli altri no", () => {
    const b = { goal: null, limits: { shopping: 270, spesa: 100 }, glide: { shopping: { target: 60, since: "2026-12" }, spesa: { target: 50, since: "2026-12" } } };
    expect(Object.keys(keepGlide(b, { shopping: 200, spesa: 100 }))).toEqual(["spesa"]);
  });
});
