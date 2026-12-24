import { describe, expect, it } from "vitest";
import type { Movement } from "@/lib/flows";
import type { Goal } from "@/lib/goals";
import { isSalary, newSalaries, previousSalary, salaryKey, salaryMessage, savePlan } from "@/lib/salary";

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
const goal = (g: Partial<Goal>): Goal => ({
  id: "g",
  name: "Fondo emergenza",
  target: 6000,
  deadline: null,
  link: { kind: "cash" },
  saved: 0,
  monthly: null,
  note: null,
  updatedAt: "2026-01-01",
  ...g,
});
const plain = (s: string) => s.replace(/ /g, " ");

describe("riconoscere lo stipendio", () => {
  it("dalla causale, anche la prima volta", () => {
    const m = mv("2026-12-27", 1850, "ACME SRL", { info: { text: "Emolumenti dicembre 2026" } });
    expect(isSalary(m, [m])).toBe(true);
  });

  it("dallo stesso pagatore con un importo simile in un mese precedente", () => {
    const before = mv("2026-11-27", 1800, "Bonifico da ACME SRL");
    const now = mv("2026-12-27", 1850, "Bonifico da ACME SRL");
    expect(isSalary(now, [now, before])).toBe(true);
    expect(previousSalary(now, [now, before])?.id).toBe(before.id);
  });

  it("non un rimborso piccolo, un'entrata una tantum o una spesa", () => {
    const gift = mv("2026-12-20", 500, "Mario Rossi");
    const small = mv("2026-12-20", 120, "Rimborso stipendio Vinted");
    const out = mv("2026-12-20", -1850, "Emolumenti");
    expect(isSalary(gift, [gift])).toBe(false);
    expect(isSalary(small, [small])).toBe(false);
    expect(isSalary(out, [out])).toBe(false);
  });

  it("non gli importi troppo diversi dallo stesso pagatore", () => {
    const before = mv("2026-11-10", 450, "Mario Rossi");
    const now = mv("2026-12-10", 3000, "Mario Rossi");
    expect(isSalary(now, [now, before])).toBe(false);
  });

  it("solo quelli recenti, dal giorno di attivazione, non in attesa", () => {
    const old = mv("2026-11-27", 1800, "Stipendio novembre");
    const pending = mv("2026-12-27", 1850, "Stipendio dicembre", { info: { pending: true } });
    const booked = mv("2026-12-28", 1850, "Stipendio dicembre");
    expect(newSalaries([old, pending, booked], "2026-01-01", "2026-12-28").map((m) => m.id)).toEqual([booked.id]);
    expect(newSalaries([booked], "2026-12-29", "2026-12-29")).toEqual([]);
  });

  it("l'impronta resta uguale quando cambia l'id", () => {
    const a = mv("2026-12-27", 1850, "Stipendio");
    const b = { ...a, id: "acc:altro", date: "2026-12-28" };
    expect(salaryKey(a)).toBe(salaryKey(b));
  });
});

describe("quanto mettere da parte", () => {
  it("le quote mensili degli obiettivi aperti", () => {
    const goals = [
      goal({ name: "Fondo emergenza", monthly: 200 }),
      goal({ name: "Vacanze", link: { kind: "manual" }, saved: 400, target: 1000, deadline: "2027-06" }),
      goal({ name: "Già fatto", link: { kind: "manual" }, saved: 1000, target: 1000, monthly: 50 }),
      goal({ name: "Scaduto", deadline: "2026-01", monthly: 80 }),
    ];
    const plan = savePlan(1850, goals, 300, "2026-12-27");
    expect(plan.source).toBe("goals");
    expect(plan.items).toEqual([
      { name: "Fondo emergenza", amount: 200 },
      { name: "Vacanze", amount: 100 },
    ]);
    expect(plan.amount).toBe(300);
  });

  it("senza obiettivi: l'obiettivo del Budget, poi il 20%", () => {
    expect(savePlan(1850, [], 250, "2026-12-27")).toMatchObject({ amount: 250, source: "budget" });
    expect(savePlan(1850, [], null, "2026-12-27")).toMatchObject({ amount: 370, source: "share" });
    expect(savePlan(500, [goal({ monthly: 900 })], null, "2026-12-27").amount).toBe(500);
  });

  it("il messaggio dice importo, confronto, proposta e cosa resta", () => {
    const before = mv("2026-11-27", 1800, "ACME");
    const now = mv("2026-12-27", 1850, "ACME");
    const text = plain(salaryMessage(now, { amount: 300, source: "goals", items: [{ name: "Vacanze <2027>", amount: 300 }] }, before));
    expect(text).toContain("È arrivato lo stipendio: 1.850,00 €");
    expect(text).toContain("+50,00 € rispetto al precedente");
    expect(text).toContain("Metti subito da parte <b>300,00 €</b>");
    expect(text).toContain("Vacanze &lt;2027&gt;");
    expect(text).toContain("restano 1.550,00 €");
  });
  it("chiude il mese dei conti appena finito, con il confronto se c'è", () => {
    const now = mv("2026-12-24", 1850, "STIPENDIO");
    const plan = { amount: 300, source: "budget" as const, items: [] };
    const text = plain(salaryMessage(now, plan, null, { month: "2026-12", income: 1800, spending: 1400, saved: 400, prevSaved: 250 }));
    expect(text).toContain("Com'è andato dicembre");
    expect(text).toContain("risparmiati <b>400,00 €</b>, +150,00 € sul mese prima");
    expect(plain(salaryMessage(now, plan, null, { month: "2026-12", income: 1800, spending: 1900, saved: -100, prevSaved: null }))).toContain("spesi 100,00 € più di quanto è entrato");
    expect(plain(salaryMessage(now, plan, null))).not.toContain("Com'è andato");
  });
});
