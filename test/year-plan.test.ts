import { describe, expect, it } from "vitest";
import { spendable, yearFund, yearPlan, yearHorizon } from "@/lib/year-plan";
import { forecastBalance } from "@/lib/forecast";
import type { Deadline } from "@/lib/deadlines";
import type { Movement } from "@/lib/flows";

const today = "2026-12-10";
const d = (over: Partial<Deadline>): Deadline => ({ id: "x", name: "Bollo auto", date: "2027-06-10", amount: 120, repeat: "yearly", remindDays: 7, note: null, updatedAt: "", ...over });
const mv = (date: string, amount: number, party: string): Movement => ({ id: date + party, date, amount, currency: "EUR", party, account: "Banca, Conto", kind: amount > 0 ? "in" : "out" });

describe("fondo per le spese annuali", () => {
  it("quota al mese e quanto dovrebbe esserci già oggi", () => {
    const f = yearFund([d({}), d({ id: "r", name: "Revisione", date: "2028-12-10", amount: 80, years: 2 }), d({ id: "n", repeat: "none" }), d({ id: "z", name: "Documento", amount: null })], [], today);
    expect(f.items.map((i) => i.name)).toEqual(["Bollo auto", "Revisione"]);
    expect(f.monthly).toBeCloseTo(120 / 12 + 80 / 24, 2);
    // Bollo tra sei mesi: metà; revisione tra due anni esatti: ancora niente
    expect(f.ready).toBeGreaterThan(59);
    expect(f.ready).toBeLessThan(61);
  });
  it("un premio annuale riconosciuto dai movimenti, senza contarlo due volte se è anche una scadenza", () => {
    const rec = [{ party: "Assicurazione Uno", amount: 360, next: "2026-12-20", every: 12 }, { party: "Bollo auto", amount: 120, next: "2027-06-10", every: 12 }, { party: "Luce", amount: 60, next: "2027-01-10", every: 2 }];
    const f = yearFund([d({})], rec, today);
    expect(f.items.map((i) => i.name)).toEqual(["Assicurazione Uno", "Bollo auto"]);
    expect(f.yearly).toBe(480);
  });
});

describe("quanto puoi spendere", () => {
  const item = (date: string, amount: number | null, source = "ricorrente") => ({ date, amount, source }) as never;
  const fund = yearFund([d({}), d({ id: "s", name: "Regali", date: "2026-12-20", amount: 200 })], [], today);
  it("toglie carte, emergenze, impegni fino allo stipendio e fondo annuale, una volta sola", () => {
    const s = spendable({ cash: 3000, cards: 100, emergency: 1000, items: [item("2026-12-15", 300), item("2026-12-20", 200, "manuale"), item("2026-12-24", 50), item("2026-12-15", 100, "carta"), item("2026-12-16", null)], fund, payDate: "2026-12-24", today });
    // Lo stipendio arriva il 24: quello che parte quel giorno lo paga lui. I regali sono già tra gli impegni.
    expect(s.commitments).toBe(500);
    expect(s.fund).toBeCloseTo(fund.items.find((i) => i.name === "Bollo auto")!.ready, 2);
    expect(s.amount).toBeCloseTo(3000 - 100 - 1000 - 500 - s.fund, 2);
    expect(s.days).toBe(14);
    expect(s.perDay).toBeCloseTo(s.amount / 14, 2);
  });
  it("sotto paga niente tanto al giorno: dividere per un giorno direbbe di spendere tutto oggi", () => {
    const x = { cash: 2000, cards: 0, emergency: null, items: [], fund: yearFund([], [], today), today };
    expect(spendable({ ...x, payDate: today }).perDay).toBeNull();
    expect(spendable({ ...x, payDate: "2026-12-12" }).perDay).toBeNull();
    expect(spendable({ ...x, payDate: "2026-12-14" }).perDay).toBe(500);
  });
  it("mai un tanto al giorno negativo; senza stipendio si guardano 30 giorni", () => {
    const s = spendable({ cash: 100, cards: 0, emergency: null, items: [item("2026-12-15", 300)], fund: yearFund([], [], today), payDate: null, today });
    expect(s).toMatchObject({ amount: -200, perDay: 0, until: "2027-01-09", emergency: null });
  });
});

describe("piano dei prossimi 12 mesi", () => {
  const moves = [
    ...["2026-09-25", "2026-10-27", "2026-11-27"].map((x) => mv(x, 1500, "STIPENDIO")),
    ...["2026-09-05", "2026-10-05", "2026-11-05", "2026-12-05"].map((x) => mv(x, -400, "BONIFICO A Neri Luca per affitto")),
    ...["2026-09-20", "2026-10-20", "2026-11-20"].map((x) => mv(x, -200, "RATA FINANZIAMENTO ESEMPIO")),
  ];
  const f = forecastBalance({ start: 1000, today, moves, cards: [], manual: [d({}), d({ id: "m", name: "Box", date: "2026-12-12", amount: 30, repeat: "monthly" })], horizon: yearHorizon(today), limits: [{ amount: 200, times: 3 }] });
  const p = yearPlan(f, today, null);
  it("dodici mesi, il primo da oggi, che tornano con la previsione", () => {
    expect(p.months).toHaveLength(12);
    expect(p.months[0].month).toBe("2026-12");
    expect(p.months.at(-1)!.month).toBe("2027-11");
    expect(p.months.at(-1)!.end).toBe(f.end);
    let balance = 1000;
    for (const m of p.months) expect(m.end).toBeCloseTo((balance += m.income - m.out - m.saved), 1);
  });
  it("le rate finiscono e le scadenze mensili si ripetono", () => {
    expect(f.events.filter((e) => /finanziamento/i.test(e.label)).map((e) => e.date)).toEqual(["2026-12-20", "2027-01-20", "2027-02-20"]);
    expect(f.events.filter((e) => e.label === "Box")).toHaveLength(12);
  });
  it("i mesi stretti sono quelli sotto la soglia, o sotto zero", () => {
    expect(p.tight).toEqual([]);
    expect(yearPlan(f, today, 100_000).tight).toHaveLength(12);
  });
});
