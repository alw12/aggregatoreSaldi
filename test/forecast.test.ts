import { describe, expect, it } from "vitest";
import type { Movement } from "@/lib/flows";
import type { Deadline } from "@/lib/deadlines";
import { forecastBalance, lowBalanceMessage } from "@/lib/forecast";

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
const today = "2026-12-10";
// Stipendio il 27, affitto il 1°, Netflix il 15; spese di tutti i giorni 300 € in 30 giorni (10 € al giorno)
const moves: Movement[] = [
  mv("2026-10-27", 1800, "ACME Stipendio"),
  mv("2026-11-27", 1800, "ACME Stipendio"),
  mv("2026-11-01", -700, "Affitto Rossi"),
  mv("2026-12-01", -700, "Affitto Rossi"),
  mv("2026-10-15", -12.99, "Netflix"),
  mv("2026-11-15", -12.99, "Netflix"),
  mv("2026-11-05", -1200, "Mediaworld"), // una tantum: fuori dalla media
  ...Array.from({ length: 30 }, (_, i) => mv(`2026-11-${String(i + 1).padStart(2, "0")}`.replace("2026-11-31", "2026-12-01"), -10, `Bar ${i}`)),
];
const manual: Deadline[] = [{ id: "d1", name: "Bollo auto", date: "2026-12-20", amount: 180, repeat: "yearly", remindDays: 7, note: null, updatedAt: "" }];

describe("saldo previsto", () => {
  const f = forecastBalance({ start: 1000, today, moves, cards: [{ name: "Visa", balance: 250, nextCharge: "2026-12-15" }], manual, threshold: 600 });

  it("eventi: stipendio, fisse, carta e scadenze con importo", () => {
    const ev = f.events.map((e) => `${e.date} ${e.kind} ${e.label} ${e.amount}`);
    expect(ev).toContain("2026-12-27 stipendio Stipendio 1800");
    expect(ev).toContain("2027-01-01 fissa Affitto Rossi -700");
    expect(ev).toContain("2026-12-15 fissa Netflix -12.99");
    expect(ev).toContain("2026-12-15 carta Addebito carta Visa -250");
    expect(ev).toContain("2026-12-20 scadenza Bollo auto -180");
    expect(ev.some((e) => e.includes("Mediaworld"))).toBe(false);
  });

  it("spese di tutti i giorni dalla media, senza fisse e una tantum", () => {
    // 300 € di bar in 56 giorni di dati (dal primo movimento): la Mediaworld e le fisse non contano
    expect(f.daily).toBeCloseTo(300 / 56, 2);
  });

  it("saldo giorno per giorno, minimo e primo giorno sotto la soglia", () => {
    expect(f.days).toHaveLength(30);
    expect(f.days[0].date).toBe("2026-12-11");
    const d15 = f.days.find((d) => d.date === "2026-12-15")!;
    expect(d15.balance).toBeCloseTo(1000 - 5 * f.daily - 262.99, 1);
    expect(f.below?.date).toBe("2026-12-20");
    expect(f.low.date).toBe("2026-12-26");
    expect(f.end).toBeGreaterThan(f.low.balance);
  });

  it("senza soglia nessun avviso; già sotto oggi", () => {
    expect(forecastBalance({ start: 1000, today, moves, cards: [], manual: [] }).below).toBeNull();
    expect(forecastBalance({ start: 100, today, moves, cards: [], manual: [], threshold: 200 }).below).toEqual({ date: today, balance: 100 });
  });

  it("stipendio in ritardo di pochi giorni: domani", () => {
    const late = forecastBalance({ start: 0, today: "2026-12-29", moves, cards: [], manual: [] });
    expect(late.events.find((e) => e.kind === "stipendio")?.date).toBe("2026-12-30");
  });

  it("messaggio con soglia, giorno e uscite principali", () => {
    const text = lowBalanceMessage(f, 600, "BBVA, Conto", today).replace(/ /g, " ");
    expect(text).toContain("BBVA, Conto sotto 600 € tra 10 giorni");
    expect(text).toContain("Addebito carta Visa: 250 €");
    expect(text).toContain("Bollo auto: 180 €");
  });
});
