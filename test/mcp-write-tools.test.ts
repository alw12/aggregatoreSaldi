import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Overview } from "@/lib/overview";
import type { Movement } from "@/lib/flows";
import type { Tool } from "@/lib/mcp";
import { validateArgs } from "@/lib/mcp";

// Redis in memoria: basta quello che usano i salvataggi toccati dagli strumenti
const db = new Map<string, unknown>();
const hash = (k: string) => (db.get(k) as Record<string, unknown> | undefined) ?? {};
const fake = {
  get: async (k: string) => db.get(k) ?? null,
  set: async (k: string, v: unknown) => (db.set(k, v), "OK"),
  del: async (...ks: string[]) => ks.filter((k) => db.delete(k)).length,
  hget: async (k: string, f: string) => hash(k)[f] ?? null,
  hgetall: async (k: string) => (Object.keys(hash(k)).length ? { ...hash(k) } : null),
  hset: async (k: string, v: Record<string, unknown>) => (db.set(k, { ...hash(k), ...v }), Object.keys(v).length),
  hdel: async (k: string, ...fs: string[]) => {
    const h = { ...hash(k) };
    for (const f of fs) delete h[f];
    db.set(k, h);
    return fs.length;
  },
};

const TODAY = "2026-12-15";
const mv = (id: string, amount: number, party: string): Movement => ({ id, date: TODAY, amount, currency: "EUR", party, account: "BBVA, Conto", kind: amount >= 0 ? "in" : "out" });
const cena = mv("a1", -60, "Ristorante Da Mario");
const overview = {
  moves: [cena],
  rawMoves: [cena],
  debts: [],
  catRules: {},
  banks: [{ bank: "BBVA", accounts: [{ uid: "acc1", label: "Conto", currency: "EUR", amount: 4000 }] }],
  manual: [{ id: "m1", name: "Contanti", currency: "EUR", amount: 50, updatedAt: "" }],
} as unknown as Overview;

vi.mock("@/lib/store", async (orig) => ({ ...(await orig<object>()), kv: () => fake }));
vi.mock("@/lib/history", async (orig) => ({ ...(await orig<object>()), todayRome: () => TODAY }));
vi.mock("@/lib/overview", async (orig) => ({ ...(await orig<object>()), loadOverview: async () => overview }));

const { buildWriteTools, writeEnabled, setWriteEnabled, WRITE_INSTRUCTIONS } = await import("@/lib/mcp-write-tools");
const { buildTools } = await import("@/lib/mcp-tools");
const { listSubMarks } = await import("@/lib/extras-store");
const { listDeadlines } = await import("@/lib/deadline-store");
const { listGoals } = await import("@/lib/goal-store");
const { listCredits } = await import("@/lib/credit-store");
const { loadTagStore } = await import("@/lib/tag-store");
const { getBudget } = await import("@/lib/budget-store");
const { getManualAccount } = await import("@/lib/manual");
const { listCatRules } = await import("@/lib/cat-store");
const { listManualMoves } = await import("@/lib/manual-moves");

/** Come il server: prima il controllo dello schema, poi lo strumento. */
const run = async (name: string, args: Record<string, unknown> = {}) => {
  const t = buildWriteTools().find((x) => x.name === name) as Tool;
  if (!t) throw new Error(`manca ${name}`);
  const bad = validateArgs(t.inputSchema, args);
  if (bad) throw new Error(bad);
  return (await t.run(args)) as Record<string, unknown>;
};

beforeEach(() => {
  db.clear();
  db.set("saldi:manual-accounts", { m1: { id: "m1", name: "Contanti", currency: "EUR", amount: 50, updatedAt: "" } });
});

describe("strumenti che scrivono", () => {
  it("tutti marcati come scrittura, nessun nome in comune con quelli di lettura, tutti nelle istruzioni", () => {
    const write = buildWriteTools();
    const read = new Set(buildTools().map((t) => t.name));
    for (const t of write) {
      expect(t.write).toBeDefined();
      expect(read.has(t.name)).toBe(false);
      expect(WRITE_INSTRUCTIONS).toContain(`\`${t.name}\``);
    }
  });

  it("interruttore: acceso se mai scelto, poi si spegne e riaccende", async () => {
    expect(await writeEnabled()).toBe(true);
    await setWriteEnabled(false);
    expect(await writeEnabled()).toBe(false);
    await setWriteEnabled(true);
    expect(await writeEnabled()).toBe(true);
  });

  it("scadenza: nuova, modifica parziale, fatta (passa all'anno dopo), elimina", async () => {
    const r = await run("salva_scadenza", { cosa: "Bollo auto", data: "2027-01-20", importo: 210, ripetizione: "yearly" });
    expect(r).toMatchObject({ fatto: "scadenza aggiunta", cosa: "Bollo auto", importo: 210, promemoria_giorni: 7 });
    const id = r.id as string;
    await run("salva_scadenza", { id, promemoria_giorni: 14 });
    expect(await listDeadlines()).toMatchObject([{ id, name: "Bollo auto", date: "2027-01-20", amount: 210, remindDays: 14, repeat: "yearly" }]);
    expect(await run("chiudi_scadenza", { id, azione: "fatta" })).toMatchObject({ prossima: "2028-01-20" });
    await run("chiudi_scadenza", { id, azione: "elimina" });
    expect(await listDeadlines()).toEqual([]);
  });

  it("scadenza: errori chiari", async () => {
    await expect(run("salva_scadenza", { cosa: "X", data: "2027-02-30" })).rejects.toThrow(/Data non valida/);
    await expect(run("salva_scadenza", { cosa: "X", data: "2027-02-01", categoria: "casa" })).rejects.toThrow(/importo/);
    await expect(run("salva_scadenza", { id: "nessuna", cosa: "X" })).rejects.toThrow(/non trovata/);
    await expect(run("salva_scadenza", { cosa: "X", data: "2027-02-01", ripetizione: "weekly" })).rejects.toThrow(/uno di/);
  });

  it("obiettivo: collegato a un conto, poi modificato ed eliminato", async () => {
    const r = await run("salva_obiettivo", { nome: "Fondo emergenza", traguardo: 6000, entro: "2027-12", fonte: "conto:m1" });
    expect(r).toMatchObject({ fatto: "obiettivo aggiunto", fonte: "conto: Contanti" });
    const [g] = await listGoals();
    expect(g.link).toEqual({ kind: "account", id: "m:m1" });
    await run("salva_obiettivo", { id: g.id, traguardo: 8000 });
    expect((await listGoals())[0]).toMatchObject({ name: "Fondo emergenza", target: 8000, deadline: "2027-12" });
    await expect(run("salva_obiettivo", { nome: "X", traguardo: 10, fonte: "conto:sparito" })).rejects.toThrow(/Conto non trovato/);
    await run("elimina_obiettivo", { id: g.id });
    expect(await listGoals()).toEqual([]);
  });

  it("credito da una spesa, rimborso a mano, chiusura", async () => {
    const r = await run("registra_credito", { persona: "Anna", movimento: "a1", importo: 30 });
    expect(r).toMatchObject({ persona: "Anna", importo: 30, data: TODAY, spesa: "Ristorante Da Mario" });
    const id = r.id as string;
    await run("aggiorna_credito", { id, azione: "rimborso", importo: 10 });
    await run("aggiorna_credito", { id, azione: "chiudi" });
    expect(await listCredits()).toMatchObject([{ id, payments: [{ amount: 10, how: "contanti", date: TODAY }], closed: { how: "manual" } }]);
    await expect(run("registra_credito", { persona: "Anna" })).rejects.toThrow(/importo/);
    await expect(run("registra_credito", { persona: "Anna", movimento: "zzz" })).rejects.toThrow(/Movimento non trovato/);
  });

  it("etichetta: aggiunge e toglie", async () => {
    expect(await run("etichetta_movimento", { movimento: "a1", etichetta: "Compleanno" })).toMatchObject({ etichette: ["Compleanno"] });
    expect(await run("etichetta_movimento", { movimento: "a1", etichetta: "compleanno", azione: "togli" })).toMatchObject({ etichette: [] });
    expect(Object.keys(await loadTagStore())).toHaveLength(0);
    await expect(run("etichetta_movimento", { movimento: "a1", etichetta: "Mai messa", azione: "togli" })).rejects.toThrow(/non ha/);
  });

  it("categoria della controparte: regola salvata, auto la toglie", async () => {
    expect(await run("categoria_controparte", { movimento: "a1", categoria: "shopping" })).toMatchObject({ categoria: "Shopping", automatica: false });
    expect(Object.values(await listCatRules())).toContain("shopping");
    await run("categoria_controparte", { movimento: "a1", categoria: "auto" });
    expect(Object.values(await listCatRules())).not.toContain("shopping");
    await expect(run("categoria_controparte", { movimento: "a1", categoria: "boh" })).rejects.toThrow(/Categoria sconosciuta/);
  });

  it("movimento a mano: spesa in contanti scala il saldo, eliminarla lo rimette", async () => {
    const r = await run("aggiungi_movimento", { importo: -12.5, controparte: "Mercato rionale", conto: "contanti", categoria: "spesa", nota: "frutta" });
    expect(r).toMatchObject({ fatto: "movimento aggiunto", importo: -12.5, data: TODAY, conto: "Contanti", tipo: "out", categoria: "Spesa", saldo_aggiornato: { prima: 50, adesso: 37.5 } });
    const id = r.id as string;
    expect(id.startsWith("man:")).toBe(true);
    expect(await listManualMoves()).toMatchObject([{ id, party: "Mercato rionale", account: "Contanti", currency: "EUR", manual: true, balanceOf: "m1", info: { note: "frutta" } }]);
    expect((await getManualAccount("m1"))?.amount).toBe(37.5);
    expect(Object.values(await listCatRules())).toContain("spesa");
    // Lo stesso movimento due volte: si ferma, a meno di "doppio"
    await expect(run("aggiungi_movimento", { importo: -12.5, controparte: "Mercato rionale", conto: "m1" })).rejects.toThrow(/già un movimento uguale/);
    expect(await run("elimina_movimento", { id })).toMatchObject({ fatto: "movimento eliminato", saldo_ripristinato: { prima: 37.5, adesso: 50 } });
    expect(await listManualMoves()).toEqual([]);
  });

  it("movimento a mano: senza conto, entrata, saldo lasciato com'è", async () => {
    expect(await run("aggiungi_movimento", { importo: 100, controparte: "Nonna", data: "2026-12-01" })).toMatchObject({ conto: "A mano", tipo: "in", categoria: null, saldo_aggiornato: null });
    expect(await run("aggiungi_movimento", { importo: 20, controparte: "Vendita usato", conto: "m1", aggiorna_saldo: "no" })).toMatchObject({ saldo_aggiornato: null });
    expect((await getManualAccount("m1"))?.amount).toBe(50);
    expect(await listManualMoves()).toHaveLength(2);
  });

  it("movimento a mano: errori chiari", async () => {
    await expect(run("aggiungi_movimento", { importo: 0, controparte: "X" })).rejects.toThrow(/zero/);
    await expect(run("aggiungi_movimento", { importo: -5, controparte: "X", data: "2027-01-01" })).rejects.toThrow(/futuro/);
    await expect(run("aggiungi_movimento", { importo: -5, controparte: "X", data: "2024-01-01" })).rejects.toThrow(/tiene i movimenti dal/);
    await expect(run("aggiungi_movimento", { importo: 5, controparte: "X", tipo: "out" })).rejects.toThrow(/segno meno/);
    await expect(run("aggiungi_movimento", { importo: -5, controparte: "X", conto: "BBVA" })).rejects.toThrow(/conto collegato/);
    await expect(run("aggiungi_movimento", { importo: -5, controparte: "X", conto: "Salvadanaio" })).rejects.toThrow(/Contanti \(m1\)/);
    await expect(run("aggiungi_movimento", { importo: -5, controparte: "X", categoria: "boh" })).rejects.toThrow(/Categoria sconosciuta/);
    await expect(run("elimina_movimento", { id: "a1" })).rejects.toThrow(/Storno/);
    await expect(run("elimina_movimento", { id: "man:sparito" })).rejects.toThrow(/non trovato/);
  });

  it("budget: un tetto alla volta, 0 lo toglie, risparmio è l'obiettivo mensile", async () => {
    await run("imposta_tetto_budget", { categoria: "ristoranti", importo: 200 });
    await run("imposta_tetto_budget", { categoria: "spesa", importo: 400 });
    await run("imposta_tetto_budget", { categoria: "ristoranti", importo: 0 });
    await run("imposta_tetto_budget", { categoria: "risparmio", importo: 500 });
    expect(await getBudget()).toMatchObject({ limits: { spesa: 400 }, goal: 500 });
  });

  it("spesa fissa: chiusa sparisce, riaperta torna; con due importi serve sceglierne uno", async () => {
    const before = overview.moves;
    const fee = (d: string, amount: number, k: string): Movement => ({ ...mv(`${k}${d}`, amount, "Servizio Prova"), date: d });
    overview.moves = [...before, ...["2026-10-03", "2026-11-03", "2026-12-03"].flatMap((d) => [fee(d, -20, "a"), fee(d, -3, "b")])];
    try {
      await expect(run("chiudi_spesa_fissa", { controparte: "Servizio Prova", azione: "chiusa" })).rejects.toThrow(/indica `importo`/);
      expect(await run("chiudi_spesa_fissa", { controparte: "Servizio Prova", importo: 20, azione: "chiusa" })).toMatchObject({ fatto: "spesa fissa chiusa", importo: 20 });
      expect(Object.values(await listSubMarks())).toMatchObject([{ status: "chiuso", amount: 20 }]);
      await run("chiudi_spesa_fissa", { controparte: "Servizio Prova", azione: "riapri" });
      expect(await listSubMarks()).toEqual({});
      await expect(run("chiudi_spesa_fissa", { controparte: "Mai Vista", azione: "chiusa" })).rejects.toThrow(/non trovata/);
    } finally {
      overview.moves = before;
    }
  });

  it("conto manuale: nuovo saldo", async () => {
    expect(await run("aggiorna_conto_manuale", { id: "m1", saldo: 80.5 })).toMatchObject({ prima: 50, adesso: 80.5 });
    expect((await getManualAccount("m1"))?.amount).toBe(80.5);
    await expect(run("aggiorna_conto_manuale", { id: "x", saldo: 1 })).rejects.toThrow(/non trovato/);
  });

  it("viaggio: inizia ed etichetta le spese di oggi, poi finisce", async () => {
    expect(await run("viaggio", { azione: "inizia", nome: "Lisbona 2026" })).toMatchObject({ nome: "Lisbona 2026", spese_di_oggi_etichettate: 1 });
    expect(await run("viaggio", { azione: "fine" })).toMatchObject({ fatto: "viaggio chiuso", al: TODAY });
  });
});
