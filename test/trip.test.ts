import { describe, expect, it } from "vitest";
import type { Movement } from "@/lib/flows";
import { spendDay, tripEveningMessage, tripOpen, tripSpends, tripSummary, type Trip } from "@/lib/trip";

let n = 0;
const mv = (date: string, amount: number, party: string, extra: Partial<Movement> = {}): Movement => ({
  id: `acc:${n++}`,
  date,
  amount,
  currency: "EUR",
  party,
  account: "BBVA, Conto",
  kind: amount >= 0 ? "in" : "out",
  ...extra,
});
const trip = (extra: Partial<Trip> = {}): Trip => ({ name: "Lisbona 2026", since: "2026-12-03", until: null, startedAt: "2026-12-03T08:00:00Z", ...extra });

describe("modalità viaggio", () => {
  const moves = [
    mv("2026-12-02", -30, "Esselunga"), // prima della partenza
    mv("2026-12-05", -85, "Time Out Market", { info: { opDate: "2026-12-03" } }), // contabilizzata dopo
    mv("2026-12-04", -40, "Uber"),
    mv("2026-12-05", -12, "Pasteis de Belem"),
    mv("2026-12-05", 1500, "Stipendio"),
    mv("2026-12-05", -200, "Giroconto", { kind: "internal" }),
  ];

  it("il giorno della spesa è quello dell'acquisto", () => {
    expect(spendDay(moves[1])).toBe("2026-12-03");
    expect(spendDay(mv("2026-12-05", -1, "x", { info: { opDate: "2026-12-09" } }))).toBe("2026-12-05");
  });

  it("solo le uscite fatte durante il viaggio", () => {
    expect(tripSpends(moves, trip(), "2026-12-05").map((m) => m.party)).toEqual(["Time Out Market", "Uber", "Pasteis de Belem"]);
    expect(tripSpends(moves, trip({ until: "2026-12-04" }), "2026-12-05").map((m) => m.party)).toEqual(["Time Out Market", "Uber"]);
  });

  it("riepilogo e messaggio della sera", () => {
    const s = tripSummary(moves, trip(), "2026-12-05");
    expect(s).toMatchObject({ days: 3, total: 137, today: 12, count: 3 });
    expect(s.perDay).toBeCloseTo(45.67, 2);
    expect(s.biggest?.party).toBe("Time Out Market");
    const t = tripEveningMessage(trip(), s);
    expect(t).toContain("Lisbona 2026</b> · giorno 3");
    expect(t).toContain("Oggi <b>12,00 €</b> · in tutto <b>137,00 €</b>");
  });

  it("dopo la fine si aspettano ancora per qualche giorno le spese in ritardo", () => {
    expect(tripOpen(null, "2026-12-05")).toBe(false);
    expect(tripOpen(trip(), "2026-12-05")).toBe(true);
    expect(tripOpen(trip({ until: "2026-12-05" }), "2026-12-10")).toBe(true);
    expect(tripOpen(trip({ until: "2026-12-05" }), "2026-12-11")).toBe(false);
  });
});
