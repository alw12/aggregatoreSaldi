import { describe, expect, it } from "vitest";
import type { Movement } from "@/lib/flows";
import { noSpend, noSpendMessage } from "@/lib/no-spend";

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

describe("giorni senza spese", () => {
  const today = "2026-12-07";
  const moves = [
    mv("2026-11-20", -10, "Bar"),
    mv("2026-12-02", -25, "Esselunga"),
    mv("2026-12-03", -18, "Pizzeria"),
    mv("2026-12-05", 1500, "Stipendio"), // le entrate non contano
    mv("2026-12-06", -200, "Giroconto", { kind: "internal" }),
    mv("2026-12-07", -5, "Bar", { currency: "USD" }),
  ];

  it("serie di fila, giorni del mese e record", () => {
    const r = noSpend(moves, today);
    expect(r.streak).toBe(4); // 4, 5, 6, 7 dicembre
    expect(r.todayFree).toBe(true);
    expect(r.monthFree).toBe(5); // 1, 4, 5, 6, 7
    expect(r.monthRecord).toBe(4);
    expect(r.month.map((d) => d.free)).toEqual([true, false, false, true, true, true, true]);
  });

  it("una spesa di oggi azzera la serie", () => {
    const r = noSpend([...moves, mv(today, -3, "Edicola")], today);
    expect(r.streak).toBe(0);
    expect(r.todayFree).toBe(false);
    expect(noSpendMessage(r)).toBeNull();
  });

  it("la carta conta nel giorno dell'acquisto", () => {
    const r = noSpend([...moves, mv(today, -9, "Libreria", { info: { opDate: "2026-12-05" } })], today);
    expect(r.streak).toBe(2);
  });

  it("le spese fisse non interrompono la serie", () => {
    const rent = ["2026-09-01", "2026-10-01", "2026-11-01", "2026-12-06"].map((d) => mv(d, -600, "Affitto Rossi"));
    expect(noSpend([...moves, ...rent], today).streak).toBe(4);
  });

  it("messaggio della sera solo da 2 giorni in su", () => {
    const t = noSpendMessage(noSpend(moves, today));
    expect(t).toContain("4 giorni di fila");
    expect(t).toContain("Record del mese");
    expect(noSpendMessage({ streak: 1, todayFree: true, monthRecord: 1, monthFree: 1, month: [] })).toBeNull();
  });

  it("niente dati prima del primo movimento: non conta come giorno libero", () => {
    expect(noSpend([mv("2026-12-06", -4, "Bar")], today).monthFree).toBe(1);
  });
});
