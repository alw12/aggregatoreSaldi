import { describe, expect, it } from "vitest";
import { guessCategory, learnWords, unsortedParties } from "@/lib/suggest-category";
import type { Movement } from "@/lib/flows";

const m = (party: string, amount = -10, info: Movement["info"] = {}, date = "2026-12-01"): Movement => ({ id: party + amount + date, date, amount, currency: "EUR", party, account: "A", kind: "out", info });

describe("spese in Altro", () => {
  it("propone dal codice esercente, dalla causale, dal nome e dalle correzioni simili", () => {
    expect(guessCategory(m("Xyz Srl", -10, { mcc: "5812" }))?.category).toBe("ristoranti");
    expect(guessCategory(m("Xyz Srl", -10, { text: "acquisto presso farmacia comunale" }))?.category).toBe("salute");
    expect(guessCategory(m("Parking Duomo"))?.category).toBe("trasporti");
    expect(guessCategory(m("Rossini Due"), learnWords({ rules: { "rossini uno": "spesa" } }))?.category).toBe("spesa");
    expect(guessCategory(m("Xyz Srl"))).toBeNull();
  });
  it("non impara da correzioni in disaccordo", () => {
    expect(learnWords({ rules: { "rossini uno": "spesa", "rossini due": "salute" } }).size).toBe(0);
  });
  it("raggruppa per negozio dal più caro e salta chi hai lasciato in Altro apposta", () => {
    const moves = [m("Qwerty", -5), m("Qwerty", -7), m("Zxcvb", -50), m("Asdfg", -99), m("Esselunga", -80), m("Vecchio", -500, {}, "2025-01-01")];
    const u = unsortedParties(moves, { rules: { asdfg: "altro" } }, "2026-09-01");
    expect(u.list.map((x) => [x.name, x.total, x.count])).toEqual([["Zxcvb", 50, 1], ["Qwerty", 12, 2]]);
    expect(u.total).toBe(62);
  });
});
