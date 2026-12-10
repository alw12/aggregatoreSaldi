import { describe, expect, it } from "vitest";
import { addMonthsKeepDay, afterDone, buildCalendar, dueReminders, nextOccurrence, reminderMessage, repeatLabel, type Deadline } from "@/lib/deadlines";

const d = (p: Partial<Deadline>): Deadline => ({ id: "x", name: "Bollo auto", date: "2026-03-31", amount: 210, repeat: "yearly", remindDays: 7, note: null, updatedAt: "", ...p });
const none = { cards: [], debts: [], recurring: [], bonds: [] };

describe("ripetizioni", () => {
  it("stesso giorno, fine mese nei mesi corti", () => {
    expect(addMonthsKeepDay("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonthsKeepDay("2026-02-28", 1, 31)).toBe("2026-03-31");
    expect(addMonthsKeepDay("2024-02-29", 12)).toBe("2025-02-28");
  });
  it("prossima occorrenza da oggi", () => {
    expect(nextOccurrence(d({}), "2026-12-06")).toBe("2027-03-31");
    expect(nextOccurrence(d({ repeat: "monthly", date: "2026-01-31" }), "2026-12-06")).toBe("2026-12-31");
    expect(nextOccurrence(d({ repeat: "none", date: "2026-11-01" }), "2026-12-06")).toBe("2026-11-01");
    expect(nextOccurrence(d({ date: "2026-12-06" }), "2026-12-06")).toBe("2026-12-06");
  });
  it("segnata come fatta: la ripetizione dopo", () => {
    expect(afterDone(d({ date: "2026-12-10" }), "2026-12-06")).toBe("2027-12-10");
    expect(afterDone(d({ repeat: "monthly", date: "2026-10-31" }), "2026-12-06")).toBe("2027-01-31");
    expect(afterDone(d({ repeat: "none" }), "2026-12-06")).toBeNull();
  });
});

describe("calendario", () => {
  const today = "2026-12-06";
  const items = buildCalendar(
    [d({ id: "bollo", date: "2026-12-10" }), d({ id: "lontano", date: "2027-06-01", repeat: "none" })],
    {
      cards: [{ id: "c", name: "Visa", balance: 300, nextCharge: "2026-12-15" }, { id: "z", name: "Zero", balance: 0, nextCharge: "2026-12-15" }],
      debts: [{ id: "d", name: "Prestito Luca", amount: 100, dueDate: "2027-01-10" }],
      recurring: [{ key: "netflix:16", party: "NETFLIX.COM", amount: 15.99, next: "2026-12-05" }, { key: "spotify:10", party: "Spotify", amount: 9.99, next: "2026-12-12" }],
      bonds: [{ id: "b", name: "BFP 3x4", subscribedAt: "2015-01-20", maturityYears: 12, matured: false }],
    },
    today,
  );
  it("ordina per data ed esclude passate, vuote e lontane", () => {
    expect(items.map((i) => [i.source, i.name, i.date])).toEqual([
      ["manuale", "Bollo auto", "2026-12-10"],
      ["ricorrente", "Spotify", "2026-12-12"],
      ["carta", "Addebito carta Visa", "2026-12-15"],
      ["debito", "Prestito Luca", "2027-01-10"],
      ["buono", "Scade il buono BFP 3x4", "2027-01-20"],
    ]);
  });
  it("promemoria: manuali e buoni entro il preavviso, una volta", () => {
    expect(dueReminders(items, today, {}).map((i) => i.key)).toEqual(["m:bollo:2026-12-10"]);
    expect(dueReminders(items, today, { "m:bollo:2026-12-10": today })).toEqual([]);
    expect(dueReminders(items, "2026-12-21", {}).map((i) => i.source)).toEqual(["buono"]);
  });
  it("messaggio", () => {
    expect(reminderMessage(items.slice(0, 1), today)).toMatch(/<b>Bollo auto<\/b>, 210,00\s€: tra 4 giorni, giovedì 10 dicembre/);
  });
  it("nessuna scadenza", () => {
    expect(buildCalendar([], none, today)).toEqual([]);
  });
});

describe("documenti", () => {
  const doc = (p: Partial<Deadline>) => d({ name: "Patente", amount: null, years: 10, remindDays: 90, ...p });
  it("si ripetono ogni N anni", () => {
    expect(nextOccurrence(doc({ date: "2020-05-10" }), "2026-12-06")).toBe("2030-05-10");
    expect(afterDone(doc({ date: "2027-02-01" }), "2026-12-06")).toBe("2037-02-01");
    expect(afterDone(doc({ date: "2026-12-20", years: 2 }), "2026-12-06")).toBe("2028-12-20");
  });
  it("con preavviso lungo entrano nel calendario e nel promemoria prima dei 90 giorni", () => {
    const today = "2026-12-06";
    const items = buildCalendar([doc({ id: "pass", name: "Passaporto", date: "2027-05-01", remindDays: 150 })], none, today);
    expect(items.map((i) => i.date)).toEqual(["2027-05-01"]);
    expect(dueReminders(items, today, {}).map((i) => i.name)).toEqual(["Passaporto"]);
    // Senza preavviso lungo resta fuori come prima
    expect(buildCalendar([doc({ date: "2027-05-01" })], none, today)).toEqual([]);
  });
  it("etichetta della ripetizione", () => {
    expect(repeatLabel("yearly", 10)).toBe("ogni 10 anni");
    expect(repeatLabel("yearly")).toBe("ogni anno");
    expect(repeatLabel("monthly")).toBe("ogni mese");
  });
});
