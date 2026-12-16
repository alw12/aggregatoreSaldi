import { describe, expect, it } from "vitest";
import type { Overview } from "@/lib/overview";
import type { Movement } from "@/lib/flows";
import { COMMANDS, moveKey, replyFor, spendButtons, type Reply } from "@/lib/bot-replies";

let n = 0;
const mv = (date: string, amount: number, party: string, extra: Partial<Movement> = {}): Movement => ({
  id: `00000000-aaaa-bbbb-cccc-000000000000:${"ref".repeat(10)}${n++}`,
  date,
  amount,
  currency: "EUR",
  party,
  account: "BancoPosta, Conto",
  kind: amount >= 0 ? "in" : "out",
  ...extra,
});

const today = "2026-12-03";
const moves = [
  mv("2026-12-03", -4.5, "PAGAMENTO POS BAR CENTRALE 03/12/2026 08.15 LECCE Op.12345 carta ****1234"),
  mv("2026-12-03", -32.1, "Esselunga"),
  mv("2026-12-02", -12, "Pizzeria Da Mario"),
  mv("2026-12-01", 1800, "Stipendio"),
  mv("2026-11-28", -45, "Esselunga"),
  mv("2026-11-20", -200, "Scalable Capital", { kind: "invest" }),
  mv("2026-10-02", -9.99, "Netflix.com"),
].sort((a, b) => b.date.localeCompare(a.date));

const o = {
  banks: [{ sessionId: "s", bank: "BancoPosta", country: "IT", validUntil: "2027-03-01", daysLeft: 80, expired: false, fetchedAt: "2026-12-03T14:30:00Z", accounts: [{ uid: "u", label: "Conto", currency: "EUR", amount: 1234.56 }] }],
  manual: [{ id: "m", name: "Contanti", currency: "EUR", amount: 50, updatedAt: "2026-12-01" }],
  holdings: [],
  portfolioError: null,
  bonds: [],
  cards: [],
  debts: [],
  beni: [],
  moves,
  budget: { limits: { spesa: 100 }, goal: null },
  catRules: {},
  history: [],
  failed: 0,
  refreshing: false,
  accountsCount: 2,
  oldestFetch: null,
  otherCurrencies: [],
  isEmpty: false,
  today: null,
  days: [],
  totals: { cash: 1284.56, holdings: 0, holdingsCost: null, holdingsGain: null, bonds: 0, invested: 0, beni: 0, cards: 0, debts: 0, net: 1284.56, netWithBeni: 1284.56 },
} as unknown as Overview;

const plain = (r: Reply) => r.text.replace(/ /g, " ");
const data = (r: Reply) => r.buttons.flat().flatMap((b) => (b.data ? [b.data] : []));

describe("bot Telegram", () => {
  it("menu e comandi", () => {
    expect(data(replyFor("/menu", o, today))).toContain("c:saldi");
    expect(COMMANDS.every(([c]) => /^[a-z]{1,32}$/.test(c))).toBe(true);
    // Ogni comando del menu ha una risposta diversa dal menu stesso (tranne menu)
    for (const [c] of COMMANDS.filter(([c]) => c !== "menu" && c !== "cerca")) expect(replyFor(`/${c}`, o, today).text).not.toBe(replyFor("/menu", o, today).text);
  });

  it("saldi: patrimonio e ogni conto", () => {
    const t = plain(replyFor("/saldi", o, today));
    expect(t).toContain("Patrimonio netto: 1.284,56 €");
    expect(t).toContain("• Conto: 1.234,56 €");
    expect(t).toContain("• Contanti: 50,00 €");
  });

  it("oggi: spese con luogo, ora e categoria, e un pulsante per ciascuna", () => {
    const r = replyFor("oggi", o, today);
    const t = plain(r);
    expect(t).toContain("Oggi: 36,60 €</b> in 2 spese");
    expect(t).toContain("• 4,50 € Bar Centrale (Lecce, 08:15) · Ristoranti e bar");
    expect(t).toContain("Ieri: 12,00 €");
    expect(data(r).filter((d) => d.startsWith("mv:"))).toHaveLength(2);
  });

  it("categorie del mese e dettaglio di una categoria con il budget", () => {
    const r = replyFor("/categorie", o, today);
    expect(plain(r)).toContain("Spesa: <b>32,10 €</b>");
    expect(data(r)).toContain("cat:spesa:m");
    const d = plain(replyFor("cat:spesa:m", o, today));
    expect(d).toContain("Spesa a dicembre: 32,10 €</b> in 1 spesa");
    expect(d).toContain("32% di 100,00 €");
    expect(d).toContain("• Esselunga: 32,10 €");
  });

  it("settimana: ultimi 7 giorni", () => {
    expect(plain(replyFor("/settimana", o, today))).toContain("Ultimi 7 giorni: <b>93,60 €</b>");
  });

  it("scheda del movimento toccato", () => {
    const bar = moves.find((m) => m.party.includes("BAR"))!;
    const r = replyFor(`mv:${moveKey(bar.id)}`, o, today);
    const t = plain(r);
    expect(t).toContain("<b>-4,50 €</b> · Bar Centrale");
    expect(t).toContain("alle 08:15");
    expect(t).toContain("Dove: Lecce");
    expect(t).toContain("Carta ****1234");
    expect(r.buttons.flat().some((b) => b.url?.includes("google.com/maps"))).toBe(true);
    expect(replyFor("mv:sconosciuto", o, today).text).toContain("non più");
  });

  it("testo libero = ricerca", () => {
    const t = plain(replyFor("esselunga", o, today));
    expect(t).toContain("2 movimenti");
    expect(t).toContain("Speso in tutto: 77,10 € · questo mese 32,10 €");
    expect(replyFor("/cerca", o, today).text).toContain("almeno 2 lettere");
  });

  it("con il mese dal 27 i totali partono dal 27 del mese prima", () => {
    const o27 = { ...o, budget: { ...o.budget, startDay: 27 } } as Overview;
    const t = plain(replyFor("/categorie", o27, today));
    expect(t).toContain("Spese di dicembre · 27 nov – 26 dic");
    // Anche l'Esselunga del 28 novembre è nel mese di dicembre
    expect(t).toContain("Spesa: <b>77,10 €</b>");
    expect(plain(replyFor("/mese", o27, today))).toContain("Dicembre</b> · 27 nov – 26 dic");
  });

  it("i pulsanti stanno nei 64 byte di Telegram", () => {
    const all = ["/menu", "/oggi", "/settimana", "/categorie", "/movimenti", "/mese", "/budget", "esselunga"].flatMap((c) => data(replyFor(c, o, today)));
    all.push(...spendButtons(moves[0], {}).flat().flatMap((b) => (b.data ? [b.data] : [])));
    for (const d of all) expect(new TextEncoder().encode(d).length).toBeLessThanOrEqual(64);
    expect(new Set(moves.map((m) => moveKey(m.id))).size).toBe(moves.length);
  });
});
