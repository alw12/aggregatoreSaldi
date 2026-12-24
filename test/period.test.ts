import { describe, expect, it } from "vitest";
import type { Movement } from "@/lib/flows";
import { CALENDAR, periodCfg, periodDay, periodDays, periodEnd, periodLabel, periodOf, periodStart, type PeriodCfg } from "@/lib/period";
import { budgetLines, completeMonths, forecastMonth } from "@/lib/budget";
import { monthlyFlows } from "@/lib/flows";
import { monthReport, reportMonths } from "@/lib/report";
import { previousPeriod } from "@/lib/compare";

const P27: PeriodCfg = { start: 27, weekend: false };
const P27W: PeriodCfg = { start: 27, weekend: true };

let n = 0;
const mv = (date: string, amount: number, party: string): Movement => ({ id: String(n++), date, amount, currency: "EUR", party, account: "A", kind: amount >= 0 ? "in" : "out" });

describe("mese dei conti", () => {
  it("dal 1°: il mese di calendario, come prima", () => {
    expect(periodOf("2026-12-04")).toBe("2026-12");
    expect(periodStart("2026-02")).toBe("2026-02-01");
    expect(periodEnd("2026-02")).toBe("2026-02-28");
    expect(periodDay("2026-12-04")).toBe(4);
    expect(periodLabel("2026-12")).toBe("dicembre");
  });

  it("dal 27 al 26: porta il nome del mese in cui finisce", () => {
    expect(periodOf("2026-11-26", P27)).toBe("2026-11");
    expect(periodOf("2026-11-27", P27)).toBe("2026-12");
    expect(periodOf("2026-12-04", P27)).toBe("2026-12");
    expect(periodOf("2026-12-27", P27)).toBe("2027-01");
    expect(periodStart("2026-12", P27)).toBe("2026-11-27");
    expect(periodEnd("2026-12", P27)).toBe("2026-12-26");
    expect(periodDay("2026-12-04", P27)).toBe(8);
    expect(periodDays("2026-12", P27)).toBe(30);
    expect(periodDays("2026-03", P27)).toBe(28); // 27 febbraio - 26 marzo
    expect(periodLabel("2026-12", P27)).toBe("dicembre (27 nov – 26 dic)");
  });

  it("se il 27 le banche sono chiuse il mese parte dal giorno lavorativo prima", () => {
    // 27 dicembre 2026 è domenica, il 26 e il 25 sono festa: gennaio parte giovedì 24
    expect(periodStart("2027-01", P27W)).toBe("2026-12-24");
    expect(periodOf("2026-12-24", P27W)).toBe("2027-01");
    expect(periodOf("2026-12-23", P27W)).toBe("2026-12");
    expect(periodEnd("2026-12", P27W)).toBe("2026-12-23");
    // 27 giugno 2026 è sabato: luglio parte venerdì 26
    expect(periodStart("2026-07", P27W)).toBe("2026-06-26");
    // 27 novembre 2026 è venerdì: nessuno spostamento
    expect(periodStart("2026-12", P27W)).toBe("2026-11-27");
  });

  it("l'inizio può scivolare nel mese prima", () => {
    const P2W: PeriodCfg = { start: 2, weekend: true }; // 2 gennaio 2027 è sabato, il 1° è festa
    expect(periodStart("2027-02", P2W)).toBe("2026-12-31");
    expect(periodOf("2026-12-31", P2W)).toBe("2027-02");
    expect(periodOf("2026-12-30", P2W)).toBe("2027-01");
  });

  it("impostazione salvata", () => {
    expect(periodCfg(null)).toEqual(CALENDAR);
    expect(periodCfg({ startDay: 1 })).toEqual(CALENDAR);
    expect(periodCfg({ startDay: 27, startWeekend: true })).toEqual(P27W);
    expect(periodCfg({ startDay: 31 })).toEqual(CALENDAR);
  });
});

describe("calcoli con il mese dal 27", () => {
  // Stipendio il 27, affitto il 1°, spesa a metà mese, da fine agosto a inizio dicembre
  const moves: Movement[] = [];
  for (const m of ["2026-08", "2026-09", "2026-10", "2026-11"]) {
    moves.push(mv(`${m}-27`, 2000, "Stipendio"), mv(`${m}-28`, -100, "Esselunga"));
  }
  for (const m of ["2026-09", "2026-10", "2026-11", "2026-12"]) moves.push(mv(`${m}-01`, -700, "Affitto"), mv(`${m}-15`, -200, "Conad"));
  moves.push(mv("2026-12-03", -50, "Lidl"));
  const today = "2026-12-04";

  it("entrate e uscite per mese: lo stipendio del 27 conta nel mese dopo", () => {
    const flows = monthlyFlows(moves, P27);
    expect(flows.map((f) => f.month)).toEqual(["2026-09", "2026-10", "2026-11", "2026-12"]);
    expect(flows.find((f) => f.month === "2026-10")).toMatchObject({ income: 2000, spending: 1000 });
    expect(flows.find((f) => f.month === "2026-12")).toMatchObject({ income: 2000, spending: 1050 });
    // A calendario lo stipendio di novembre e l'affitto di dicembre stanno in mesi diversi
    expect(monthlyFlows(moves).find((f) => f.month === "2026-12")).toMatchObject({ income: 0, spending: 950 });
  });

  it("mesi interi, report e previsione", () => {
    expect(completeMonths(moves, "2026-12", P27)).toEqual(["2026-09", "2026-10", "2026-11"]);
    expect(reportMonths(moves, today, P27)).toEqual(["2026-11", "2026-10", "2026-09"]);
    expect(monthReport(moves, "2026-11", today, {}, 500, P27).totals).toMatchObject({ income: 2000, spending: 1000, saved: 0, balance: 1000 });
    const f = forecastMonth(moves, today, P27);
    expect(f.month).toBe("2026-12");
    expect(f.daysLeft).toBe(23); // dal 4 al 26 dicembre
    expect(f.spending.sofar).toBe(850);
    expect(f.spending.expected).toBe(1050); // manca la spesa del 15
    expect(f.income.expected).toBe(2000);
  });

  it("budget per categoria sul mese dal 27", () => {
    const [l] = budgetLines(moves, { spesa: 400 }, today, {}, P27);
    expect(l.spent).toBe(150); // Esselunga del 28/11 e Lidl del 3/12
  });

  it("confronto con lo stesso tratto del mese prima", () => {
    expect(previousPeriod("2026-12", today, moves, P27)).toEqual({ from: "2026-10-27", to: "2026-11-03", label: "rispetto a novembre fino al 3 novembre" });
    expect(previousPeriod("2026-11", today, moves, P27)).toEqual({ from: "2026-09-27", to: "2026-10-26", label: "rispetto a ottobre" });
  });
});
