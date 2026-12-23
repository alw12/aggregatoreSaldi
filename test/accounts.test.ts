import { describe, expect, it } from "vitest";
import { accountHref, accountIdOf, accountSeries, cleanPref, moveAccount, movementLabels, orderBanks, prefKey, seriesChange, suggestTransfers, transferText, type Outlook } from "@/lib/accounts";
import { balancePair } from "@/lib/eb";
import { chargesOn, mainAccount } from "@/lib/forecast";
import { computeAlerts } from "@/lib/alerts";
import type { Movement } from "@/lib/flows";
import type { Overview } from "@/lib/overview";

const bank = (sessionId: string, amounts: number[], positions: (number | undefined)[] = []) => ({
  sessionId,
  accounts: amounts.map((amount, i) => ({ uid: `${sessionId}${i}`, currency: "EUR", amount, position: positions[i] })),
});

describe("ordine dei conti", () => {
  it("senza una scelta vince il saldo, con una scelta il posto; i conti nuovi vanno in fondo", () => {
    expect(orderBanks([bank("a", [10]), bank("b", [50]), bank("c", [])]).map((b) => b.sessionId)).toEqual(["b", "a", "c"]);
    expect(orderBanks([bank("new", [999]), bank("b", [50], [1]), bank("a", [10], [0])]).map((b) => b.sessionId)).toEqual(["a", "b", "new"]);
    expect(orderBanks([bank("a", [1, 2], [5, 3])])[0].accounts.map((x) => x.uid)).toEqual(["a1", "a0"]);
  });
  it("si muove dentro la banca, al bordo sposta la banca intera, agli estremi resta fermo", () => {
    const g = [["a1", "a2"], ["b1"]];
    expect(moveAccount(g, "a2", -1)).toEqual([["a2", "a1"], ["b1"]]);
    expect(moveAccount(g, "a2", 1)).toEqual([["b1"], ["a1", "a2"]]);
    expect(moveAccount(g, "a1", -1)).toEqual(g);
    expect(moveAccount(g, "boh", 1)).toEqual(g);
  });
});

describe("preferenze", () => {
  it("seguono l'IBAN; vuote si tolgono; soglia zero resta", () => {
    expect(prefKey({ uid: "x", iban: "it60 x054" })).toBe("IT60X054");
    expect(prefKey({ uid: "x" })).toBe("x");
    expect(cleanPref({ nick: "  ", hidden: false })).toBeNull();
    expect(cleanPref({ nick: " Casa ", threshold: 0 })).toEqual({ nick: "Casa", threshold: 0 });
  });
  it("l'indirizzo della scheda va e torna", () => {
    for (const id of ["9dddbb9a-5015", "m:f3308ced"]) expect(accountIdOf(accountHref(id).slice("/conto/".length))).toBe(id);
  });
});

describe("nomi nei movimenti", () => {
  it("solo i conti rinominati, e mai due conti con lo stesso nome", () => {
    const s = [{ aspsp: { name: "Revolut" }, accounts: [{ uid: "a", label: "Mario" }, { uid: "b", label: "X" }] }];
    expect(movementLabels(s, { a: { nick: "Viaggi" } })).toEqual({ "Revolut, Mario": "Revolut, Viaggi" });
    expect(movementLabels([...s, ...s], { a: { nick: "Viaggi" } })).toEqual({});
  });
});

describe("andamento di un conto", () => {
  const days = [
    { date: "2026-12-01", accounts: [{ id: "vecchio", name: "BBVA, Conto", amount: 100 }] },
    { date: "2026-12-10" },
    { date: "2026-12-16", accounts: [{ id: "nuovo", name: "BBVA, Conto", amount: 80 }] },
  ];
  it("ritrova il conto dal nome dopo un ricollegamento", () => {
    const s = accountSeries(days, "nuovo", "BBVA, Conto");
    expect(s.map((p) => p.value)).toEqual([100, 80]);
    expect(seriesChange(s, 50.5, "2026-12-23", 7)).toEqual({ delta: -29.5, from: "2026-12-16" });
    expect(seriesChange(s, 50, "2026-12-23", 30)).toBeNull();
    expect(seriesChange(s, null, "2026-12-23", 7)).toBeNull();
  });
});

describe("giroconti suggeriti", () => {
  const a = (p: Partial<Outlook> & { id: string }): Outlook => ({ name: p.id, amount: 1000, low: 1000, threshold: null, below: null, canSend: true, ...p });
  const today = "2026-12-23";
  it("dal conto con più margine, arrotondato ai 10 € sopra, entro il giorno lavorativo prima", () => {
    // Sotto dal lunedì 4 gennaio: il giorno lavorativo prima è giovedì 31 dicembre (1° festivo, poi weekend)
    const t = suggestTransfers([a({ id: "rev", amount: 188, low: 53, threshold: 100, below: "2027-01-04" }), a({ id: "bbva", low: 900 }), a({ id: "poste", low: 300 })], today);
    expect(t).toMatchObject([{ from: "bbva", to: "rev", amount: 50, by: "2026-12-31", covers: true }]);
    expect(transferText(t[0], today)).toBe("Sposta 50 € da bbva a rev entro giovedì 31 dicembre.");
  });
  it("chi manda resta sopra la sua soglia; i contanti non mandano; mai una data passata", () => {
    const t = suggestTransfers([a({ id: "rev", low: -200, threshold: 0, below: today }), a({ id: "bbva", low: 400, threshold: 300 }), a({ id: "m:c", low: 5000, canSend: false })], today);
    expect(t).toMatchObject([{ from: "bbva", amount: 100, covers: false, by: today }]);
  });
  it("il margine non si promette due volte; senza margine niente", () => {
    const t = suggestTransfers([a({ id: "x", low: 0, threshold: 80, below: "2026-12-29" }), a({ id: "y", low: 0, threshold: 80, below: "2026-12-30" }), a({ id: "z", low: 100 })], today);
    expect(t.map((x) => [x.to, x.amount])).toEqual([["x", 80], ["y", 20]]);
    expect(suggestTransfers([a({ id: "x", low: 0, threshold: 80, below: "2026-12-29" }), a({ id: "z", low: 5 })], today)).toEqual([]);
  });
});

describe("disponibile e contabile", () => {
  const b = (balance_type: string, amount: string, currency = "EUR") => ({ balance_type, balance_amount: { amount, currency } }) as Parameters<typeof balancePair>[0][number];
  it("solo se ci sono entrambi, nella stessa valuta", () => {
    expect(balancePair([b("CLBD", "100"), b("ITBD", "90"), b("ITAV", "80.5")])).toEqual({ available: 80.5, booked: 90 });
    expect(balancePair([b("ITAV", "80")])).toBeNull();
    expect(balancePair([b("ITAV", "80", "USD"), b("CLBD", "80")])).toBeNull();
  });
});

describe("carte e scadenze su un conto solo", () => {
  const mv = (date: string, amount: number, party: string, account: string): Movement => ({ id: date + party, date, amount, currency: "EUR", party, account, kind: amount < 0 ? "out" : "in" });
  const today = "2026-12-23";
  const moves = [mv("2026-12-15", -200, "Nexi Payments", "Poste"), mv("2026-12-10", -5, "Bar", "BBVA"), mv("2026-12-11", -5, "Bar 2", "BBVA"), mv("2025-12-20", -180, "Bollo auto", "Revolut")];
  it("ognuna dal conto da cui è partita l'ultima volta, altrimenti dal principale", () => {
    expect(mainAccount(moves, today)).toBe("BBVA");
    const on = (acc: string) => { const c = chargesOn(acc, moves, [{ name: "Visa" }], [{ name: "Bollo auto" }, { name: "Dentista" }], today); return [...c.cards, ...c.manual].map((x) => x.name); };
    expect(on("Poste")).toEqual(["Visa"]);
    expect(on("BBVA")).toEqual(["Dentista"]);
    expect(on("Revolut")).toEqual(["Bollo auto"]);
  });
  it("senza movimenti non si perde niente", () => {
    expect(chargesOn("BBVA", [], [{ name: "Visa" }], [], today).cards).toHaveLength(1);
  });
});

describe("saldo scritto a mano dimenticato", () => {
  const o = (bankAmount: number | null) =>
    ({
      banks: [{ sessionId: "s", bank: "BancoPosta", daysLeft: 100, expired: false, fetchedAt: "2026-12-23T10:00:00Z", accounts: [{ uid: "u", label: "Conto", currency: "EUR", amount: 300, manualAt: "2026-12-20T12:00:00Z", bankAmount }] }],
      cards: [], debts: [], bonds: [], moves: [], totals: { cash: 300 },
    }) as unknown as Overview;
  it("dopo 3 giorni avvisa e dice cosa legge la banca", () => {
    expect(computeAlerts(o(250), "2026-12-22").some((a) => a.key.startsWith("override"))).toBe(false);
    const a = computeAlerts(o(250), "2026-12-23").find((x) => x.key.startsWith("override"))!;
    expect(a.text).toMatch(/BancoPosta è fermo a 300,00.*20 dicembre: la banca dice 250,00/);
    expect(a.href).toBe("/conto/u");
    expect(computeAlerts(o(300), "2026-12-23")[0].text).toContain("dice lo stesso");
    expect(computeAlerts(o(null), "2026-12-23")[0].text).toMatch(/20 dicembre\.$/);
  });
});
