import { describe, expect, it } from "vitest";
import { subscriptions } from "@/lib/subscriptions";
import type { Movement } from "@/lib/flows";

let n = 0;
const out = (date: string, amount: number, party: string): Movement => ({ id: `m${n++}`, date, amount: -amount, currency: "EUR", party, account: "Banca, conto", kind: "out" });

describe("abbonamenti", () => {
  const moves = [
    out("2026-05-01", 40, "Supermercato"),
    out("2026-07-05", 12.99, "NETFLIX.COM"), out("2026-08-05", 12.99, "NETFLIX.COM"), out("2026-09-05", 12.99, "NETFLIX.COM"),
    out("2026-10-05", 15.99, "NETFLIX.COM"), out("2026-11-05", 15.99, "NETFLIX.COM"),
    out("2026-09-12", 9.99, "Spotify"), out("2026-10-12", 9.99, "Spotify"), out("2026-11-12", 9.99, "Spotify"),
    out("2026-10-20", 30, "Palestra Fit"), out("2026-11-19", 30, "Palestra Fit"),
  ];
  const s = subscriptions(moves, "2026-11-20");
  const by = (name: string) => s.items.find((i) => i.party.toLowerCase().startsWith(name))!;

  it("costo al mese e all'anno", () => {
    expect(s.items.map((i) => i.party).sort()).toEqual(["NETFLIX.COM", "Palestra Fit", "Spotify"]);
    expect(s.monthly).toBe(55.98);
    expect(s.yearly).toBe(671.76);
    expect(by("spotify").yearly).toBe(119.88);
  });
  it("aumento di prezzo: prima e da quando", () => {
    expect(by("netflix")).toMatchObject({ amount: 15.99, previous: 12.99, changedAt: "2026-10-05", isNew: false });
    expect(s.raised.map((r) => r.party)).toEqual(["NETFLIX.COM"]);
    expect(by("spotify")).toMatchObject({ previous: null, changedAt: null });
  });
  it("nuovo: comparso negli ultimi 60 giorni", () => {
    expect(by("palestra").isNew).toBe(true);
    expect(by("spotify").isNew).toBe(false);
  });
  it("tua quota: dall'ultimo addebito, senza cambiare ciò che si riconosce", () => {
    const mine = moves.map((m) => (m.date === "2026-11-05" ? { ...m, amount: -8 } : m)).filter((m) => m.date !== "2026-11-12");
    const q = subscriptions(moves, "2026-11-20", {}, mine);
    const of = (name: string) => q.items.find((i) => i.party.toLowerCase().startsWith(name))!;
    expect(of("netflix")).toMatchObject({ amount: 15.99, mine: 8, previous: 12.99 });
    expect(of("spotify")).toMatchObject({ amount: 9.99, mine: 0 }); // stornata o segnata "Non contare"
    expect(q).toMatchObject({ monthly: 55.98, mineMonthly: 38 });
    expect(s.mineMonthly).toBe(s.monthly);
  });
});
