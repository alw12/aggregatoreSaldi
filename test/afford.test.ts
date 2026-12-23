import { describe, expect, it } from "vitest";
import { affordability, affordReason, parsePurchase, payments } from "@/lib/afford";
import type { BalanceForecast, ForecastEvent } from "@/lib/forecast";
import type { Goal } from "@/lib/goals";

const TODAY = "2026-12-10";
const day = (n: number) => new Date(Date.UTC(2026, 11, 10 + n)).toISOString().slice(0, 10);
/** Da `start`, 10 € al giorno, stipendio di 1000 il giorno 17. */
function forecast(start: number, daily = 10): BalanceForecast {
  const pay: ForecastEvent = { date: day(17), label: "Stipendio", amount: 1000, kind: "stipendio" };
  let b = start;
  const days = Array.from({ length: 30 }, (_, i) => {
    b += -daily + (i + 1 === 17 ? 1000 : 0);
    return { date: day(i + 1), balance: b, events: i + 1 === 17 ? [pay] : [] };
  });
  const low = days.reduce((a, d) => (d.balance < a.balance ? d : a));
  return { start, daily, days, events: [pay], low, end: b, range: null, salary: null, below: null };
}
const base = { today: TODAY, threshold: null, budget: null, goals: [], avgSaved: null };
const buy = (price: number, months = 1) => ({ name: "x", price, months });

describe("posso permettermelo", () => {
  it("sì quando resta margine, e il saldo dopo è quello di prima meno il prezzo", () => {
    const a = affordability({ ...base, purchase: buy(100), forecast: forecast(1000) });
    expect(a.verdict).toBe("si");
    expect(a.low.before.balance).toBe(840);
    expect(a.low.after.balance).toBe(740);
    expect(a.end.after).toBe(a.end.before - 100);
  });
  it("aspetta lo stipendio se oggi si scende sotto la soglia", () => {
    const a = affordability({ ...base, purchase: buy(300), forecast: forecast(500), threshold: 100 });
    expect(a.verdict).toBe("aspetta");
    expect(a.waitUntil).toBe(day(17));
    expect(a.waitIsPayday).toBe(true);
    expect(affordReason(a)).toContain("quando arriva lo stipendio");
  });
  it("no se non c'è un giorno buono, e dice se si è corti comunque", () => {
    const a = affordability({ ...base, purchase: buy(5000), forecast: forecast(500) });
    expect(a).toMatchObject({ verdict: "no", waitUntil: null, alreadyShort: false });
    expect(affordability({ ...base, purchase: buy(2000), forecast: forecast(50) }).alreadyShort).toBe(true);
  });
  it("stretto se sfora il tetto o lascia meno di una settimana di spese", () => {
    expect(affordability({ ...base, purchase: buy(100), forecast: forecast(1000), budget: { label: "Shopping", limit: 60, spent: 20 } }).verdict).toBe("attenzione");
    expect(affordability({ ...base, purchase: buy(300), forecast: forecast(500) }).verdict).toBe("attenzione");
  });
  it("a rate esce solo quella del mese, e la somma fa il prezzo", () => {
    const p = payments(buy(100, 3), "2026-12-31");
    expect(p).toEqual([{ date: "2026-12-31", amount: 33.33 }, { date: "2027-01-31", amount: 33.33 }, { date: "2027-02-28", amount: 33.34 }]);
    const a = affordability({ ...base, purchase: buy(1200, 12), forecast: forecast(500), budget: { label: "Shopping", limit: 200, spent: 50 } });
    expect(a.first).toBe(100);
    expect(a.budget!.after).toBe(150);
    expect(a.low.after.balance).toBe(240);
  });
  it("dice di quanto slitta un obiettivo", () => {
    const goal = { id: "g", name: "Vacanza", target: 1000, deadline: null, link: { kind: "manual" }, saved: 500, monthly: 100 } as unknown as Goal;
    const a = affordability({ ...base, purchase: buy(300), forecast: forecast(5000), goals: [{ goal, current: 500 }] });
    expect(a.goals[0]).toMatchObject({ before: "2027-05", after: "2027-08", delayMonths: 3 });
  });
  it("legge prezzo, cosa e rate", () => {
    expect(parsePurchase("300 scarpe")).toEqual({ name: "scarpe", price: 300, months: 1 });
    expect(parsePurchase("iphone 15 900")).toEqual({ name: "iphone 15", price: 900, months: 1 });
    expect(parsePurchase("900 iphone 15")).toEqual({ name: "iphone 15", price: 900, months: 1 });
    expect(parsePurchase("divano 1.299,90€ in 12 rate")).toEqual({ name: "divano", price: 1299.9, months: 12 });
    expect(parsePurchase("49,90")).toEqual({ name: "Acquisto", price: 49.9, months: 1 });
    expect(parsePurchase("scarpe")).toBeNull();
    expect(parsePurchase("")).toBeNull();
    expect(parsePurchase("0 scarpe")).toBeNull();
  });
});
