import { describe, expect, it } from "vitest";
import { creditDates, mealWallet, nextCreditDate, validateMealSettings, type MealWalletSettings } from "@/lib/meal-wallet";
import { savingsSummary, validateSaving, type SavingAction } from "@/lib/savings-log";
import { subReminderMessage, subReminders, type SubMark } from "@/lib/sub-reminders";
import { plannedByCategory, plannedInPeriod } from "@/lib/planned";
import { budgetLines, forecastMonth, type Recurring } from "@/lib/budget";
import type { Deadline } from "@/lib/deadlines";
import { periodCfg } from "@/lib/period";

const settings: MealWalletSettings = { perMonth: 18, value: 8, day: 27, since: "2026-10-01", startCount: 5 };

describe("buoni pasto", () => {
  it("accrediti il 27 di ogni mese dopo il giorno del saldo", () => {
    expect(creditDates(settings, "2026-12-12")).toEqual(["2026-10-27", "2026-11-27"]);
    expect(creditDates({ ...settings, since: "2026-10-27" }, "2026-12-12")).toEqual(["2026-11-27"]);
    expect(nextCreditDate(settings, "2026-12-12")).toBe("2026-12-24"); // il 27 è domenica, 25 e 26 festa
    expect(nextCreditDate(settings, "2026-12-27")).toBe("2027-01-27");
  });

  it("saldo, valore, consumo medio e per quanto bastano", () => {
    const uses = [
      { id: "a", date: "2026-10-30", count: 10, note: null },
      { id: "b", date: "2026-11-28", count: 12, note: null },
      { id: "c", date: "2026-12-05", count: 4, note: null },
      { id: "z", date: "2026-09-01", count: 99, note: "prima del saldo: non conta" },
    ];
    const w = mealWallet(settings, uses, "2026-12-12");
    expect(w.credited).toBe(36);
    expect(w.used).toBe(26);
    expect(w.count).toBe(15); // 5 + 36 − 26
    expect(w.amount).toBe(120);
    expect(w.usedThisMonth).toBe(16); // dal 27/11
    expect(w.avgUse).toBeCloseTo(10.99, 2); // 26 in 72 giorni
    expect(w.monthsLeft).toBe(1.4);
    expect(w.months[0]).toEqual({ month: "2026-11", credited: 18, used: 16 });
    expect(w.lastCredit).toBe("2026-11-27");
  });

  it("controlla le impostazioni", () => {
    expect(validateMealSettings(settings)).toBeNull();
    expect(validateMealSettings({ ...settings, day: 31 })).toMatch(/Giorno/);
    expect(validateMealSettings({ ...settings, value: 0 })).toMatch(/Valore/);
  });
});

describe("registro dei risparmi", () => {
  const a = (action: string, date: string, yearly: number): SavingAction => ({ id: action, action, date, yearly, note: null, createdAt: "2026-01-01T00:00:00Z" });
  it("totale annuo, già risparmiato e da gennaio", () => {
    const s = savingsSummary([a("Netflix Premium → Standard", "2026-12-01", 84), a("Palestra disdetta", "2026-06-12", 360)], "2026-12-12");
    expect(s.yearly).toBe(444);
    expect(s.monthly).toBe(37);
    expect(s.items[0].action).toMatch(/Netflix/);
    // Palestra: 183 giorni ≈ 6 mesi ≈ 180 €; Netflix 11 giorni ≈ 2,53 €
    expect(s.items[1].realized).toBeCloseTo(180.4, 0);
    expect(s.items[0].realized).toBeCloseTo(2.53, 1);
    expect(s.thisYear).toBeCloseTo(s.realized, 2);
    expect(savingsSummary([a("Vecchia", "2025-12-12", 120)], "2026-12-12").thisYear).toBeCloseTo(113.4, 0);
  });
  it("valida le azioni", () => {
    expect(validateSaving({ action: "", date: "2026-12-01", yearly: 84 })).toMatch(/Scrivi/);
    expect(validateSaving({ action: "x", date: "2026-12-01", yearly: 0 })).toMatch(/maggiore/);
    expect(validateSaving({ action: "x", date: "2026-12-01", yearly: 84 })).toBeNull();
  });
});

describe("promemoria abbonamenti", () => {
  const rec = (party: string, next: string, amount: number): Recurring => ({ key: `${party}:${amount}`, party, amount, category: "abbonamenti", months: 3, first: "2026-09-15", last: "2026-11-15", next });
  const marks: Record<string, SubMark> = { netflix: { status: "disdire", remindDays: 3, at: "2026-12-01" }, spotify: { status: "rivedere", remindDays: 1, at: "2026-12-01" } };
  it("solo quelli segnati, entro i giorni di preavviso, una volta per rinnovo", () => {
    const items = [rec("NETFLIX", "2026-12-15", 17.99), rec("Spotify", "2026-12-15", 10.99), rec("Disney", "2026-12-13", 8.99)];
    const r = subReminders(items, marks, "2026-12-12");
    expect(r.map((x) => x.party)).toEqual(["NETFLIX"]);
    expect(r[0]).toMatchObject({ daysLeft: 3, status: "disdire", sentKey: "netflix:2026-12-15" });
    expect(subReminders(items, marks, "2026-12-12", { "netflix:2026-12-15": "2026-12-12" })).toEqual([]);
    expect(subReminders(items, marks, "2026-12-14").map((x) => x.party)).toEqual(["NETFLIX", "Spotify"]);
    expect(subReminderMessage(r)).toMatch(/NETFLIX<\/b> \(da disdire\): si rinnova tra 3 giorni/);
  });
});

describe("spese programmate", () => {
  const d = (over: Partial<Deadline>): Deadline => ({ id: "x", name: "Regalo", date: "2026-12-20", amount: 150, repeat: "none", remindDays: 7, note: null, updatedAt: "", category: "shopping", ...over });
  const p = periodCfg({ startDay: 27 });
  it("da oggi a fine mese dei conti, con le ripetizioni, solo con importo e categoria", () => {
    const list = plannedInPeriod(
      [
        d({}),
        d({ id: "fuori", date: "2026-12-28" }), // mese dei conti dopo (dal 27)
        d({ id: "passata", date: "2026-12-01" }),
        d({ id: "senza", category: null }),
        d({ id: "mese", name: "Paghetta", date: "2026-10-15", repeat: "monthly", amount: 20, category: "altro" }),
      ],
      "2026-12-12",
      p,
    );
    expect(list.map((x) => x.id)).toEqual(["mese", "x"]);
    expect(list[0].date).toBe("2026-12-15");
    expect(plannedByCategory(list).get("shopping")).toBe(150);
  });
  it("entrano nella previsione del mese e nel budget della categoria", () => {
    const planned = [{ amount: 150, category: "shopping" as const }];
    const f0 = forecastMonth([], "2026-12-12", p);
    const f = forecastMonth([], "2026-12-12", p, planned);
    expect(f.spending.expected - f0.spending.expected).toBe(150);
    expect(f.planned).toBe(150);
    expect(budgetLines([], { shopping: 300 }, "2026-12-12", {}, p, planned)[0].planned).toBe(150);
  });
});
