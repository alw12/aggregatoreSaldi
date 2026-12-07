import { describe, expect, it } from "vitest";
import type { Movement } from "@/lib/flows";
import { creditStatuses, owedByPerson, owedMessage, personMatches, repaidMessage, type Credit } from "@/lib/credits";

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
const credit = (person: string, amount: number, date: string, extra: Partial<Credit> = {}): Credit => ({
  id: `c${n++}`,
  person,
  amount,
  date,
  note: null,
  moveId: null,
  party: "Ristorante Da Mario",
  createdAt: `${date}T10:00:00Z`,
  closed: null,
  ...extra,
});

describe("riconoscere chi restituisce", () => {
  it("tutte le parole del nome, senza accenti e maiuscole, anche nella causale", () => {
    expect(personMatches("Marco Bianchi", mv("2026-12-02", 20, "BONIFICO DA BIANCHI MARCO"))).toBe(true);
    expect(personMatches("Nicolò", mv("2026-12-02", 20, "Satispay", { info: { text: "Da NICOLO ROSSI cena" } }))).toBe(true);
    expect(personMatches("Marco Bianchi", mv("2026-12-02", 20, "Marco Verdi"))).toBe(false);
    expect(personMatches("Al", mv("2026-12-02", 20, "Al Bar"))).toBe(false);
  });
});

describe("crediti", () => {
  const today = "2026-12-20";

  it("i bonifici vanno ai crediti più vecchi della stessa persona, una volta sola", () => {
    const a = credit("Marco", 30, "2026-12-01");
    const b = credit("Marco", 20, "2026-12-05");
    const c = credit("Giulia", 15, "2026-12-05");
    const moves = [mv("2026-12-06", 40, "Bonifico da Marco Bianchi"), mv("2026-11-30", 50, "Marco Bianchi"), mv("2026-12-07", 15, "Giulia Neri")];
    const s = creditStatuses([a, b, c], moves, today);
    const by = (id: string) => s.find((x) => x.credit.id === id)!;
    expect(by(a.id)).toMatchObject({ received: 30, remaining: 0, settled: true });
    expect(by(b.id)).toMatchObject({ received: 10, remaining: 10, settled: false, days: 15 });
    expect(by(c.id).settled).toBe(true);
    // il bonifico di prima dell'anticipo non conta
    expect(by(a.id).repaid.map((m) => m.date)).toEqual(["2026-12-06"]);
    expect(s[0].credit.id).toBe(b.id);
  });

  it("chiuso a mano resta chiuso e non consuma bonifici", () => {
    const a = credit("Marco", 30, "2026-12-01", { closed: { date: "2026-12-02", how: "manual" } });
    const b = credit("Marco", 20, "2026-12-03");
    const s = creditStatuses([a, b], [mv("2026-12-04", 20, "Marco")], today);
    expect(s.find((x) => x.credit.id === a.id)).toMatchObject({ settled: true, remaining: 0 });
    expect(s.find((x) => x.credit.id === b.id)?.settled).toBe(true);
  });

  it("totali per persona e messaggi", () => {
    const s = creditStatuses([credit("Marco", 30, "2026-12-01"), credit("marco", 12.5, "2026-12-10"), credit("Giulia", 8, "2026-12-18")], [], today);
    expect(owedByPerson(s)).toEqual([
      { person: "Marco", remaining: 42.5, count: 2, oldest: 19 },
      { person: "Giulia", remaining: 8, count: 1, oldest: 2 },
    ]);
    const text = owedMessage(s, 7)!.replace(/ /g, " ");
    expect(text).toContain("Ti devono ancora 42,50 €");
    expect(text).toContain("Marco: 42,50 € (2 volte), da 19 giorni");
    expect(text).not.toContain("Giulia");
    expect(owedMessage(s, 30)).toBeNull();
    expect(repaidMessage({ ...s[0], days: 3 }).replace(/ /g, " ")).toContain("Marco ti ha restituito 30,00 €");
  });
});
