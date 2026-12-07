import { describe, expect, it } from "vitest";
import type { Movement } from "@/lib/flows";
import { canonicalTag, cleanTag, entryFor, resolveTags, sameTag, tagSummaries } from "@/lib/tags";

let n = 0;
const mv = (date: string, amount: number, party: string, extra: Partial<Movement> = {}): Movement => ({
  id: `acc:${n++}`,
  date,
  amount,
  currency: "EUR",
  party,
  account: "Revolut, Conto",
  kind: amount >= 0 ? "in" : "out",
  ...extra,
});

describe("nomi delle etichette", () => {
  it("spazi compattati, lunghezza massima, confronto senza maiuscole", () => {
    expect(cleanTag("  Lisbona   2026 ")).toBe("Lisbona 2026");
    expect(cleanTag("x".repeat(60))).toHaveLength(40);
    expect(sameTag("lisbona 2026", "Lisbona  2026")).toBe(true);
    expect(canonicalTag("lisbona 2026", ["Lisbona 2026", "Casa"])).toBe("Lisbona 2026");
    expect(canonicalTag("Nuova", ["Casa"])).toBe("Nuova");
  });
});

describe("etichette dei movimenti", () => {
  it("per id, e dall'impronta quando la banca cambia l'id", () => {
    const pending = mv("2026-08-02", -42, "Time Out Market");
    const booked = { ...pending, id: "acc:booked", date: "2026-08-03" };
    const other = mv("2026-08-03", -42, "Altro posto");
    const tagged = resolveTags([booked, other], { [pending.id]: entryFor(pending, ["Lisbona 2026"]) });
    expect(tagged.get("acc:booked")).toEqual(["Lisbona 2026"]);
    expect(tagged.has(other.id)).toBe(false);
  });

  it("non si ritrova un movimento troppo lontano", () => {
    const pending = mv("2026-08-02", -42, "Time Out Market");
    const later = { ...pending, id: "acc:later", date: "2026-09-20" };
    expect(resolveTags([later], { [pending.id]: entryFor(pending, ["Lisbona"]) }).size).toBe(0);
  });

  it("totali: speso, ricevuto, netto, date e categorie", () => {
    const moves = [
      mv("2026-08-01", -320, "Ryanair"),
      mv("2026-08-02", -42, "Ristorante Tasca"),
      mv("2026-08-04", 80, "Marco Bianchi"),
      mv("2026-08-03", -200, "Revolut", { kind: "internal" }),
      mv("2026-09-01", -30, "Conad"),
      mv("2026-08-02", -100, "Scalable Capital", { kind: "invest" }),
    ];
    const tagged = new Map([
      [moves[0].id, ["Lisbona 2026"]],
      [moves[1].id, ["Lisbona 2026", "Cene"]],
      [moves[2].id, ["lisbona 2026"]],
      [moves[3].id, ["Lisbona 2026"]],
      [moves[5].id, ["Lisbona 2026"]],
    ]);
    const [cene, lisbona] = [...tagSummaries(moves, tagged)].sort((a, b) => a.name.localeCompare(b.name));
    expect(lisbona).toMatchObject({ name: "Lisbona 2026", count: 5, spent: 362, received: 80, net: 282, from: "2026-08-01", to: "2026-08-04" });
    expect(lisbona.categories.map((c) => c.key)).toEqual(["trasporti", "ristoranti"]);
    expect(lisbona.moves[0].date).toBe("2026-08-04");
    expect(cene).toMatchObject({ count: 1, spent: 42 });
  });
});
