import { describe, expect, it } from "vitest";
import type { Movement } from "@/lib/flows";
import type { Snapshot } from "@/lib/history";
import { defaultYear, reviewYears, yearMessage, yearReview } from "@/lib/year-review";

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
const snap = (date: string, total: number): Snapshot => ({ date, total, cash: total, invested: 0, cards: 0 });

const moves: Movement[] = [
  mv("2025-12-28", 1700, "ACME"),
  mv("2026-01-27", 1800, "ACME"),
  mv("2026-02-27", 1800, "ACME"),
  mv("2026-03-27", 1800, "ACME"),
  mv("2026-01-05", -60, "Esselunga"),
  mv("2026-01-12", -55, "Esselunga"),
  mv("2026-01-20", -150, "Scalable Capital", { kind: "invest" }),
  mv("2026-02-09", -70, "Esselunga"),
  mv("2026-02-14", -900, "Ryanair"),
  mv("2026-03-02", -12.99, "Netflix"),
  mv("2026-03-03", -200, "Scalable Capital", { kind: "invest" }),
  mv("2026-03-04", -500, "Revolut", { kind: "internal" }),
  mv("2026-03-10", -40, "Bar Roma"),
];

describe("l'anno in numeri", () => {
  const r = yearReview(moves, "2026", "2026-03-15", {}, [snap("2026-01-01", 10_000), snap("2026-03-15", 12_500)])!;

  it("totali senza giroconti, con gli investimenti a parte", () => {
    expect(r.partial).toBe(true);
    expect(r.totals.income).toBe(3600); // lo stipendio del 27 marzo è dopo "oggi"
    expect(r.totals.spending).toBeCloseTo(1137.99);
    expect(r.totals.invested).toBe(350);
    expect(r.totals.saved).toBe(350); // il risparmio è quello messo da parte
    expect(r.totals.balance).toBeCloseTo(3600 - 1137.99 - 350);
    expect(r.from).toBe("2026-01-01");
    expect(r.fullYear).toBe(true);
  });

  it("mesi migliori e peggiori, senza quello in corso", () => {
    expect(r.months.map((m) => m.month)).toEqual(["2026-01", "2026-02", "2026-03"]);
    expect(r.bestMonth).toEqual({ month: "2026-01", saved: 150 });
    expect(r.priciestMonth).toEqual({ month: "2026-02", spending: 970 });
  });

  it("categorie, posti, spesa più grande, abbonamenti, giorno della settimana", () => {
    expect(r.categories[0]).toMatchObject({ key: "trasporti", total: 900 });
    expect(r.frequent).toMatchObject({ party: "Esselunga", count: 3, total: 185 });
    expect(r.top[0]).toMatchObject({ party: "Ryanair", total: 900 });
    expect(r.biggest).toMatchObject({ party: "Ryanair", amount: 900, date: "2026-02-14" });
    expect(r.subscriptions).toBeCloseTo(12.99);
    expect(r.purchases).toBe(6);
    expect(r.weekday?.name).toBe("sabato");
  });

  it("patrimonio dalla prima all'ultima fotografia dell'anno", () => {
    expect(r.net).toMatchObject({ start: 10_000, end: 12_500, delta: 2500 });
  });

  it("confronto con l'anno prima solo se Saldi lo ha letto", () => {
    expect(r.prev).toBeNull();
    const older = [mv("2025-01-02", 1500, "ACME"), mv("2025-02-10", -300, "Conad"), ...moves];
    const withPrev = yearReview(older, "2026", "2026-03-15")!;
    expect(withPrev.prev).toMatchObject({ income: 1500, spending: 300 });
  });

  it("anno letto solo in parte: da quando ci sono i dati", () => {
    const late = yearReview(moves, "2025", "2026-03-15")!;
    expect(late.partial).toBe(false);
    expect(late.from).toBe("2025-12-28");
    expect(late.fullYear).toBe(false);
    expect(yearReview(moves, "2024", "2026-03-15")).toBeNull();
  });

  it("anni disponibili e anno da mostrare", () => {
    const years = reviewYears(moves);
    expect(years).toEqual(["2026", "2025"]);
    expect(defaultYear(years, "2026-03-15")).toBe("2026");
    expect(defaultYear(["2027", "2026"], "2027-01-05")).toBe("2026");
  });

  it("il messaggio di fine anno", () => {
    const text = yearMessage(r).replace(/ /g, " ");
    expect(text).toContain("Il tuo 2026 (finora)");
    expect(text).toContain("Entrate <b>3.600 €</b>");
    expect(text).toContain("Patrimonio +2.500 €");
    expect(text).toContain("Mese migliore: gennaio");
    expect(text).toContain("Dove sei andato più spesso: Esselunga, 3 volte");
    expect(text).toContain("Spesa più grande: 900 € a Ryanair il 14 febbraio");
  });
});
