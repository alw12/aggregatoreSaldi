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
    // Il 27 dicembre 2026 è domenica, il 25 e 26 festivi: lo stipendio arriva giovedì 24
    expect(ev).toContain("2026-12-24 stipendio Stipendio 1800");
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
    expect(f.low.date).toBe("2026-12-23"); // il giorno prima dello stipendio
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

  it("stipendio: mediana dei mesi, la tredicesima dell'anno prima torna a dicembre", () => {
    const pays = [
      mv("2025-12-23", 3600, "ACME Stipendio"), // stipendio e tredicesima
      mv("2026-01-27", 1800, "ACME Stipendio"),
      mv("2026-07-27", 1800, "ACME Stipendio"),
      mv("2026-08-27", 1800, "ACME Stipendio"),
      mv("2026-09-25", 1800, "ACME Stipendio"),
      mv("2026-10-27", 1800, "ACME Stipendio"),
      mv("2026-11-27", 3700, "ACME Stipendio"), // un mese con un premio: la mediana non si sposta
    ];
    const g = forecastBalance({ start: 0, today, moves: pays, cards: [], manual: [] });
    const dec = g.events.find((e) => e.kind === "stipendio")!;
    expect(dec).toMatchObject({ date: "2026-12-24", label: "Stipendio e tredicesima", amount: 3600 });
    expect(g.salary).toEqual({ amount: 1800, day: 27, from: "mediana" });
    // Con il cedolino l'importo è il suo netto
    expect(forecastBalance({ start: 0, today, moves: pays, cards: [], manual: [], salaryNet: 1850 }).salary?.amount).toBe(1850);
  });

  it("i versamenti al broker sono messi da parte, non spese di tutti i giorni", () => {
    const pac = [
      mv("2026-10-03", -100, "Trade Republic", { kind: "invest" }),
      mv("2026-11-03", -100, "Trade Republic", { kind: "invest" }),
      mv("2026-12-03", -100, "Trade Republic", { kind: "invest" }),
      mv("2026-11-20", -40, "Scalable Capital", { kind: "invest" }), // una tantum, piccola: non è una spesa
    ];
    const g = forecastBalance({ start: 1000, today, moves: [...moves, ...pac], cards: [], manual: [] });
    expect(g.events.find((e) => e.date === "2027-01-03")).toMatchObject({ kind: "risparmio", label: "Messo da parte: Trade Republic", amount: -100 });
    // Sempre e solo i 300 € di bar, ora su 68 giorni di dati (dal 3 ottobre)
    expect(g.daily).toBeCloseTo(300 / 68, 2);
  });

  it("l'addebito della carta sul conto non entra nella media (c'è già come addebito della carta)", () => {
    const bills = [mv("2026-11-15", -180, "Addebito carta di credito Visa"), mv("2026-12-01", -120, "NEXI PAYMENTS")];
    const g = forecastBalance({ start: 1000, today, moves: [...moves, ...bills], cards: [{ name: "Visa", balance: 250, nextCharge: "2026-12-15" }], manual: [] });
    expect(g.daily).toBeCloseTo(f.daily, 5);
  });

  it("scadenza scritta a mano che è già una spesa fissa: una volta sola", () => {
    const g = forecastBalance({ start: 1000, today, moves, cards: [], manual: [{ ...manual[0], id: "d2", name: "Netflix", date: "2026-12-15", amount: 12.99, repeat: "monthly" }] });
    expect(g.events.filter((e) => e.label === "Netflix")).toHaveLength(1);
    expect(g.events.some((e) => e.kind === "scadenza")).toBe(false);
  });

  it("forbice del saldo finale con settimane leggere e pesanti", () => {
    expect(f.range).not.toBeNull();
    expect(f.range!.low).toBeLessThanOrEqual(f.end);
    expect(f.range!.high).toBeGreaterThanOrEqual(f.end);
  });
});

describe("entrate ricorrenti oltre allo stipendio", () => {
  const T = "2026-12-10";
  const inc = (dates: string[], amount: number, party: string) => dates.map((d) => mv(d, amount, party));
  const run = (moves: ReturnType<typeof inc>) => forecastBalance({ start: 500, today: T, moves, cards: [], manual: [] }).events.filter((e) => e.amount > 0).map((e) => `${e.date} ${e.kind} ${e.amount}`);
  it("un'entrata uguale ogni mese, vista almeno tre volte, torna nella previsione", () => {
    expect(run(inc(["2026-09-18", "2026-10-18", "2026-11-18"], 120, "Affitto box Rossi"))).toEqual(["2026-12-18 entrata 120"]);
  });
  it("due volte non bastano, e lo stipendio non si conta due volte", () => {
    expect(run(inc(["2026-10-18", "2026-11-18"], 120, "Affitto box Rossi"))).toEqual([]);
    expect(run(inc(["2026-09-25", "2026-10-27", "2026-11-27"], 1500, "ACME Stipendio"))).toEqual(["2026-12-24 stipendio 1500"]);
  });
});
