import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Overview } from "@/lib/overview";
import type { Movement } from "@/lib/flows";

const TODAY = "2026-12-06";
const state: { overview: Partial<Overview>; deadlines: unknown[]; goals: unknown[]; slips: unknown[] } = { overview: {}, deadlines: [], goals: [], slips: [] };

vi.mock("@/lib/history", async (orig) => ({ ...(await orig<object>()), todayRome: () => TODAY }));
vi.mock("@/lib/overview", async (orig) => ({ ...(await orig<object>()), loadOverview: async () => state.overview }));
vi.mock("@/lib/deadline-store", async (orig) => ({ ...(await orig<object>()), listDeadlines: async () => state.deadlines }));
vi.mock("@/lib/goal-store", async (orig) => ({ ...(await orig<object>()), listGoals: async () => state.goals }));
vi.mock("@/lib/pension", async (orig) => ({ ...(await orig<object>()), getPensionSettings: async () => ({ birthDate: null, retireAge: 67 }) }));
vi.mock("@/lib/payslip-store", async (orig) => ({ ...(await orig<object>()), listPayslips: async () => state.slips }));

const { buildTools, INSTRUCTIONS } = await import("@/lib/mcp-tools");
const run = async (name: string, args: Record<string, unknown> = {}) => {
  const t = buildTools().find((x) => x.name === name);
  if (!t) throw new Error(`manca ${name}`);
  return (await t.run(args)) as Record<string, unknown>;
};

const out = (date: string, amount: number, party: string, i: number): Movement => ({ id: `${party}${i}`, date, amount: -amount, currency: "EUR", party, account: "Banca, conto", kind: "out" });
const months = ["2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11"];
const moves: Movement[] = [
  ...months.map((m, i) => out(`${m}-05`, i < 4 ? 12.99 : 15.99, "NETFLIX.COM", i)),
  ...months.map((m, i) => ({ id: `s${i}`, date: `${m}-27`, amount: 2000, currency: "EUR", party: "STIPENDIO", account: "Banca, conto", kind: "in" as const })),
].sort((a, b) => b.date.localeCompare(a.date));

beforeEach(() => {
  state.overview = {
    moves,
    debts: [],
    catRules: {},
    budget: { limits: {}, goal: null } as never,
    cards: [],
    bonds: [],
    banks: [{ bank: "Banca", accounts: [{ uid: "acc1", label: "conto", currency: "EUR", amount: 4000 }] }] as never,
    manual: [],
    totals: { cash: 4000, net: 10_000 } as never,
    pensionFunds: [{ id: "f", name: "Fondo", value: 10_000, contributed: 9000, monthly: 200, asOf: "2026-12-01", note: null, updatedAt: "2026-12-01", current: 10_000, paid: 9000, payments: 0, added: 0, lastPayment: "2026-12-01" }],
    publicPension: { monthly: 2000, gross: false, from: "2056-12", early: { monthly: 1500, from: "2052-12" }, note: null, updatedAt: "2026-12-06T00:00:00Z" },
  };
  state.deadlines = [
    { id: "d1", name: "Bollo auto", date: "2026-01-20", amount: 210, repeat: "yearly", remindDays: 7, note: null, updatedAt: "" },
    { id: "d2", name: "Revisione", date: "2027-08-01", amount: 80, repeat: "none", remindDays: 7, note: null, updatedAt: "" },
  ];
  state.goals = [
    { id: "g1", name: "Fondo emergenza", target: 6000, deadline: "2027-12", link: { kind: "account", id: "acc1" }, saved: 0, monthly: 200, note: null, updatedAt: "" },
    { id: "g2", name: "Viaggio", target: 1000, deadline: null, link: { kind: "account", id: "sparito" }, saved: 0, monthly: null, note: null, updatedAt: "" },
  ];
  state.slips = [{ month: "2026-11", net: 2000, birthDate: null }];
});

describe("strumenti del connettore", () => {
  it("ci sono i nuovi strumenti e le istruzioni li citano", () => {
    const names = buildTools().map((t) => t.name);
    for (const n of ["scadenze", "obiettivi", "spese_ricorrenti", "pensione", "stipendio"]) {
      expect(names).toContain(n);
      expect(INSTRUCTIONS).toContain(`\`${n}\``);
    }
  });

  it("scadenze: le ricorrenze nel periodo, il resto fuori", async () => {
    const r = await run("scadenze");
    const items = r.scadenze as { cosa: string; data: string; tra_giorni: number; si_ripete: string }[];
    expect(items.find((i) => i.cosa === "Bollo auto")).toMatchObject({ data: "2027-01-20", tra_giorni: 45, si_ripete: "ogni anno" });
    expect(items.some((i) => i.cosa === "Revisione")).toBe(false);
    expect(r.fino_al).toBe("2027-03-06");
    const long = await run("scadenze", { giorni: 365 });
    expect((long.scadenze as { cosa: string }[]).some((i) => i.cosa === "Revisione")).toBe(true);
  });

  it("obiettivi: avanzamento dal conto collegato, errore se il conto non c'è", async () => {
    const r = await run("obiettivi");
    const [a, b] = r.obiettivi as Record<string, unknown>[];
    expect(a).toMatchObject({ nome: "Fondo emergenza", attuale: 4000, percentuale: 67, mancano: 2000, ritmo_al_mese: 200, ci_arrivi_a: "2027-10", in_tempo: true, fonte: "conto: Banca, conto" });
    expect(b).toMatchObject({ nome: "Viaggio", errore: expect.any(String) });
  });

  it("spese_ricorrenti: costo annuo e cambio di prezzo", async () => {
    const r = await run("spese_ricorrenti");
    const n = (r.spese as Record<string, unknown>[]).find((s) => s.controparte === "Netflix") ?? (r.spese as Record<string, unknown>[])[0];
    expect(n).toMatchObject({ importo: 15.99, all_anno: 191.88, prezzo_precedente: 12.99, prezzo_cambiato_il: "2026-10-05" });
    expect(r.totale_annuo).toBe(191.88);
  });

  it("pensione: vecchiaia e anticipata, nette, confrontate con lo stipendio", async () => {
    const r = await run("pensione");
    const [old, early] = r.pensione_totale_netta as Record<string, number | string>[];
    expect(old).toMatchObject({ scenario: "vecchiaia", dal: "2056-12", inps_netta: 2000, tassa_fondo: 0.105 });
    expect(early).toMatchObject({ scenario: "anticipata", dal: "2052-12", inps_netta: 1500 });
    expect(old.totale_netto as number).toBeGreaterThan(2000);
    expect(old.rispetto_al_netto_di_oggi).toBe(Math.round(((old.totale_netto as number) / 2000) * 100));
    expect((r.proiezione_fondo as { pensione_dal: string; scenari: unknown[] }).pensione_dal).toBe("2056-12");
    expect((r.proiezione_fondo as { scenari: unknown[] }).scenari).toHaveLength(3);
  });
});

describe("debiti con il contratto", () => {
  const compass = {
    id: "compass",
    name: "Prestito Compass",
    amount: 6481.86,
    dueDate: null,
    note: null,
    rate: null,
    installment: 281.82,
    updatedAt: "",
    loan: { capital: 10_200, months: 48, installment: 276.82, collectionFee: 5, firstDue: "2024-11-30", dueDay: 30, insurancePremium: 612, insuranceFee: 271.67, insuranceRefundCost: 40 },
  };
  const old = { id: "marco", name: "Prestito da Marco", amount: 600, dueDate: null, note: null, rate: null, installment: 100, updatedAt: "" };

  it("debiti_e_carte: TAEG, mesi e interessi dal piano, capitale residuo accanto al residuo", async () => {
    state.overview = { ...state.overview, debts: [compass, old] as never, totals: { debts: 7081.86 } as never };
    const r = await run("debiti_e_carte");
    const [c, m] = r.debiti as Record<string, unknown>[];
    expect(c.residuo).toBe(6481.86);
    expect(Math.abs((c.capitale_residuo as number) - 5575.7)).toBeLessThan(0.05);
    expect(Math.abs((c.taeg as number) - 15.62)).toBeLessThan(0.05);
    expect(Math.abs((c.tan as number) - 13.63)).toBeLessThan(0.05);
    expect(c.mesi_rimasti_stimati).toBe(23);
    expect(c.rate_pagate).toBe(25);
    expect(c.interessi_rimasti_stimati).toBeGreaterThan(700);
    expect(c.ultima_rata).toBe("2028-10-30");
    // Senza contratto né TAEG: mesi dal residuo diviso la rata, niente interessi
    expect(m.taeg).toBeNull();
    expect(m.mesi_rimasti_stimati).toBe(6);
    expect(m.capitale_residuo).toBeNull();
  });

  it("simula_estinzione: le due modalità, il confronto e gli errori", async () => {
    state.overview = { ...state.overview, debts: [compass, old] as never };
    const r = await run("simula_estinzione", { debito: "compass", importo: 2000 });
    expect(r.data).toBe(TODAY);
    const rata = r.rata as Record<string, number>;
    const durata = r.durata as Record<string, unknown>;
    expect(rata.nuova_rata).toBeLessThan(276.82);
    expect(durata.rate_in_meno).toBeGreaterThan(5);
    expect(rata.penale).toBe(0);
    expect((r.estinguere_o_investire as { in_breve: string }).in_breve).toContain("garantito");
    const solo = await run("simula_estinzione", { debito: "Compass", importo: 2000, modalita: "durata" });
    expect(solo.rata).toBeUndefined();
    await expect(run("simula_estinzione", { debito: "marco", importo: 100 })).rejects.toThrow(/Prestiti con il contratto: Prestito Compass/);
  });
});
