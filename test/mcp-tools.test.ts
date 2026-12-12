import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Overview } from "@/lib/overview";
import type { Movement } from "@/lib/flows";

const TODAY = "2026-12-06";
const state: { overview: Partial<Overview>; deadlines: unknown[]; goals: unknown[]; slips: unknown[]; credits: unknown[] } = { overview: {}, deadlines: [], goals: [], slips: [], credits: [] };

vi.mock("@/lib/history", async (orig) => ({ ...(await orig<object>()), todayRome: () => TODAY }));
vi.mock("@/lib/overview", async (orig) => ({ ...(await orig<object>()), loadOverview: async () => state.overview }));
vi.mock("@/lib/deadline-store", async (orig) => ({ ...(await orig<object>()), listDeadlines: async () => state.deadlines }));
vi.mock("@/lib/goal-store", async (orig) => ({ ...(await orig<object>()), listGoals: async () => state.goals }));
vi.mock("@/lib/pension", async (orig) => ({ ...(await orig<object>()), getPensionSettings: async () => ({ birthDate: null, retireAge: 67 }) }));
vi.mock("@/lib/credit-store", async (orig) => ({ ...(await orig<object>()), listCredits: async () => state.credits }));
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

describe("spese divise nel connettore", () => {
  const cena: Movement = { id: "cena", date: "2026-12-03", amount: -60, currency: "EUR", party: "Pizzeria Da Gino", account: "Banca, conto", kind: "out" };
  const back: Movement = { id: "back", date: "2026-12-05", amount: 20, currency: "EUR", party: "BONIFICO DA DOMENICO ROSSI", account: "Banca, conto", kind: "in" };
  const credit = { id: "c1", person: "Domenico Rossi", amount: 20, date: "2026-12-03", note: null, moveId: "cena", party: "Pizzeria Da Gino", createdAt: "", closed: null, payments: [{ date: "2026-12-04", amount: 5, how: "contanti" }] };

  it("crediti_persone, movimenti con la quota e spese_per_categoria lordo/netto", async () => {
    state.credits = [credit];
    const raw = [back, cena];
    state.overview = { ...state.overview, rawMoves: raw, moves: [{ ...back, amount: 5, gross: 20 }, { ...cena, amount: -40, gross: -60 }], budget: { limits: { ristoranti: 100 }, goal: null } as never };
    const c = await run("crediti_persone");
    expect(c.persone).toEqual([expect.objectContaining({ persona: "Domenico Rossi", anticipato: 20, restituito: 20, di_cui_a_mano: 5, manca: 0 })]);
    const m = await run("movimenti", { dal: "2026-12-01" });
    const list = m.movimenti as Record<string, unknown>[];
    expect(list.find((x) => x.controparte === "Pizzeria Da Gino")).toMatchObject({ importo: -60, quota_mia: -40, etichette: [], una_tantum: false });
    const s = await run("spese_per_categoria", { dal: "2026-12-01", al: "2026-12-06" });
    expect(s).toMatchObject({ totale: 40, lordo: 60, netto: 40, una_tantum: 0 });
    const b = await run("budget");
    expect((b.tetti as Record<string, unknown>[])[0]).toMatchObject({ categoria: "Ristoranti e bar", speso: 40, lordo: 60, netto: 40, una_tantum: 0 });
    state.credits = [];
  });
});

describe("costo_conti", () => {
  it("costi per banca dai movimenti della banca, con i suggerimenti", async () => {
    const bp = (date: string, amount: number, party: string): Movement => ({ id: `${party}${date}`, date, amount, currency: "EUR", party, account: "BancoPosta, Conto", kind: amount < 0 ? "out" : "in" });
    const raw = [
      bp("2026-11-28", -1, "COMMISSIONI BONIFICO A Alessandro Stapane"),
      bp("2026-11-21", -2, "CANONE CONTO Relativo a Ottobre 2026"),
      bp("2026-11-21", 1, "Cashback Sconti Canone Conto Relativo A Ottobre 2026"),
      { ...bp("2026-11-10", -40, "Bonifico a Mario Rossi"), account: "BBVA, Cuenta" },
    ];
    state.overview = { ...state.overview, rawMoves: raw, banks: [{ bank: "BancoPosta", accounts: [] }, { bank: "BBVA", accounts: [] }] as never };
    const r = await run("costo_conti");
    const banche = r.banche as { banca: string; totale_periodo: number; voci: { chiave: string }[] }[];
    expect(banche[0]).toMatchObject({ banca: "BancoPosta", totale_periodo: 2 });
    expect(banche[0].voci.map((v) => v.chiave).sort()).toEqual(["bonifico", "canone"]);
    expect((r.suggerimenti as { voce: string; a: string }[]).find((x) => x.voce === "bonifico")).toMatchObject({ a: "BBVA" });
  });
});

describe("salute_finanziaria", () => {
  it("voto da 1 a 10 con le sei componenti e cosa porta al punto dopo", async () => {
    const r = await run("salute_finanziaria");
    expect(r.voto).toBeGreaterThanOrEqual(1);
    expect(r.voto).toBeLessThanOrEqual(10);
    const comp = r.componenti as { componente: string; voto: number; peso: number; obiettivo: string }[];
    expect(comp.map((c) => c.componente)).toEqual(["autonomia", "risparmio", "rata", "tasso", "patrimonio", "pensione"]);
    for (const c of comp) expect(c.voto).toBeGreaterThanOrEqual(0);
    expect(Array.isArray(r.cosa_ti_porta_al_prossimo_punto)).toBe(true);
    expect(r.andamento).toEqual([]); // senza storage nessuno storico
    expect(r.pesi).toMatchObject({ autonomia: 25, pensione: 10 });
  });
});

describe("funzioni minori", () => {
  it("buoni_pasto e risparmi_ottenuti rispondono anche senza dati salvati", async () => {
    expect((await run("buoni_pasto")).buoni_pasto).toBeNull();
    expect(await run("risparmi_ottenuti")).toMatchObject({ totale_annuo: 0, azioni: [] });
  });
  it("budget e spese_ricorrenti hanno i campi nuovi", async () => {
    const b = await run("budget");
    expect(b.spese_programmate).toEqual([]);
    const r = await run("spese_ricorrenti");
    for (const x of r.spese as Record<string, unknown>[]) expect(x).toHaveProperty("stato");
  });
});
