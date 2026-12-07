import { describe, expect, it } from "vitest";
import type { Movement } from "@/lib/flows";
import { DUP_DAYS, duplicateMessage, duplicateTransfer, fingerprint, liveMessage, parseAmount, pickNewSpending, spendMessage, spendSummary, type LiveSpend, type SentSpend } from "@/lib/spend-notify";

let n = 0;
const mv = (date: string, amount: number, party: string, extra: Partial<Movement> = {}): Movement => ({
  id: `acc:${n++}`,
  date,
  amount,
  currency: "EUR",
  party,
  account: "BancoPosta, Conto",
  kind: amount >= 0 ? "in" : "out",
  ...extra,
});
const sentOf = (...moves: Movement[]): Record<string, SentSpend> => Object.fromEntries(moves.map((m) => [m.id, { fp: fingerprint(m), date: m.date }]));
const today = "2026-12-03";

describe("spese nuove da avvisare", () => {
  it("solo uscite recenti, dal giorno di attivazione, mai avvisate", () => {
    const old = mv("2026-11-20", -30, "Conad");
    const before = mv("2026-12-01", -5, "Bar Roma");
    const done = mv("2026-12-02", -12, "Esselunga");
    const fresh = mv("2026-12-03", -4.5, "Bar Centrale");
    const income = mv("2026-12-03", 1500, "Stipendio");
    const toBroker = mv("2026-12-03", -200, "Scalable Capital", { kind: "invest" });
    const pick = pickNewSpending([old, before, done, fresh, income, toBroker], sentOf(done), [], "2026-12-02", today);
    expect(pick.notify.map((m) => m.party)).toEqual(["Bar Centrale"]);
    expect(pick.silent).toEqual([]);
  });

  it("le spese di prima dell'attivazione non arrivano, quelle degli ultimi 4 giorni sì", () => {
    const pick = pickNewSpending([mv("2026-11-28", -9, "Lidl"), mv("2026-11-29", -9, "Lidl 2")], {}, [], "2026-01-01", today);
    expect(pick.notify.map((m) => m.party)).toEqual(["Lidl 2"]);
  });

  it("un movimento in attesa che diventa contabilizzato con un id nuovo non si ripete", () => {
    const pending = mv("2026-12-02", -23.4, "PAGAMENTO POS ENI 0483 02/12/2026 18.10", { info: { pending: true } });
    const booked = mv("2026-12-03", -23.4, "PAGAMENTO POS ENI 0483 02/12/2026 18.10");
    const pick = pickNewSpending([booked], sentOf(pending), [], "2026-12-01", today);
    expect(pick.notify).toEqual([]);
    expect(pick.silent).toEqual([booked]);
  });

  it("due spese uguali vere arrivano entrambe", () => {
    const a = mv("2026-12-03", -1.2, "Bar Centrale");
    const b = mv("2026-12-03", -1.2, "Bar Centrale");
    const first = pickNewSpending([a], {}, [], "2026-12-01", today);
    expect(first.notify).toEqual([a]);
    // Il primo caffè c'è ancora: il secondo non lo sostituisce, è un'altra spesa
    expect(pickNewSpending([a, b], sentOf(a), [], "2026-12-01", today).notify).toEqual([b]);
  });

  it("una spesa già arrivata dal telefono non si ripete quando la banca la mostra", () => {
    const live: LiveSpend[] = [{ id: "L1", cents: 1250, date: "2026-12-01", merchant: "Bar Centrale" }];
    const bank = mv("2026-12-03", -12.5, "PAGAMENTO POS BAR CENTRALE");
    const other = mv("2026-12-03", -12.6, "Farmacia");
    const pick = pickNewSpending([bank, other], {}, live, "2026-12-01", today);
    expect(pick.silent).toEqual([bank]);
    expect(pick.usedLive).toEqual(["L1"]);
    expect(pick.notify).toEqual([other]);
    // Un pagamento dal telefono vale per un solo movimento
    const twice = pickNewSpending([bank, mv("2026-12-03", -12.5, "Bar Centrale")], {}, live, "2026-12-01", today);
    expect(twice.notify).toHaveLength(1);
  });
});

describe("messaggi", () => {
  it("spesa letta dalla banca: importo, posto, ora, canale, categoria e totale del mese", () => {
    const m = mv("2026-12-03", -4.5, "PAGAMENTO POS BAR CENTRALE 03/12/2026 08.15 LECCE Op.12345 carta ****1234");
    const all = [m, mv("2026-12-01", -10, "Pizzeria Da Mario"), mv("2026-11-30", -99, "Ristorante Vecchio")];
    const text = spendMessage(m, today, all);
    expect(text).toContain("<b>4,50 €</b> · Bar Centrale");
    expect(text).toContain("📍 Lecce · 🕘 oggi alle 08:15 · di persona");
    expect(text).toContain("🏷 Ristoranti e bar · BancoPosta, Conto");
    expect(text).toContain("Ristoranti e bar a dicembre: 14,50 €");
    expect(text).toContain("google.com/maps/search");
  });

  it("niente HTML dalla banca dentro il messaggio", () => {
    expect(spendMessage(mv(today, -3, "A<b>&C"), today)).toContain("A&lt;b&gt;&amp;C");
  });

  it("riepilogo quando le spese sono tante", () => {
    const moves = [mv("2026-12-02", -10, "Conad"), mv(today, -5.5, "Bar")];
    expect(spendSummary(moves, today)).toBe("💸 <b>2 spese nuove</b>, 15,50 € in tutto\n• 10,00 € Conad, ieri\n• 5,50 € Bar, oggi");
  });

  it("pagamento dal telefono", () => {
    expect(liveMessage({ amount: 3.2, currency: "EUR", merchant: "Esselunga", card: "Revolut", place: "Milano", time: "18:04" })).toBe(
      "💳 <b>3,20 €</b> · Esselunga\n📍 Milano · 🕘 18:04 · Revolut\n🏷 Spesa",
    );
  });
});

describe("importo dal telefono", () => {
  it.each([
    ["12,50 €", 12.5, "EUR"],
    ["€12.50", 12.5, "EUR"],
    ["-3,2", 3.2, "EUR"],
    ["1.234,56 €", 1234.56, "EUR"],
    ["€1,234.56", 1234.56, "EUR"],
    ["1.234 €", 1234, "EUR"],
    ["EUR 7", 7, "EUR"],
    ["$9.99", 9.99, "USD"],
    ["£4", 4, "GBP"],
  ])("%s", (raw, amount, currency) => {
    expect(parseAmount(raw)).toEqual({ amount, currency });
  });
  it("numeri e valori non validi", () => {
    expect(parseAmount(-8.5)).toEqual({ amount: 8.5, currency: "EUR" });
    expect(parseAmount("")).toBeNull();
    expect(parseAmount("gratis")).toBeNull();
    expect(parseAmount(0)).toBeNull();
    expect(parseAmount(undefined)).toBeNull();
  });
});

describe("bonifici doppi", () => {
  const bon = (date: string, amount: number, party: string, extra: Partial<Movement> = {}) =>
    mv(date, amount, party, { info: { text: `BONIFICO SEPA A FAVORE DI ${party.toUpperCase()}` }, ...extra });

  it("stessa persona e stesso importo a pochi giorni: è un possibile doppione", () => {
    const a = bon("2026-12-01", -150, "Mario Rossi");
    const b = bon("2026-12-02", -150, "Mario Rossi");
    expect(duplicateTransfer(b, [a, b])?.id).toBe(a.id);
    // vale anche guardando dall'altro lato e da un altro conto
    const c = bon("2026-12-03", -150, "Mario Rossi", { account: "Fineco, Conto" });
    expect(duplicateTransfer(c, [a, c])?.id).toBe(a.id);
  });

  it("importo diverso, persona diversa o troppi giorni dopo: no", () => {
    const a = bon("2026-11-20", -150, "Mario Rossi");
    expect(duplicateTransfer(bon("2026-12-02", -150.5, "Mario Rossi"), [a])).toBeNull();
    expect(duplicateTransfer(bon("2026-11-21", -150, "Luca Bianchi"), [a])).toBeNull();
    expect(duplicateTransfer(bon(`2026-11-${20 + DUP_DAYS + 1}`, -150, "Mario Rossi"), [a])).toBeNull();
  });

  it("con l'IBAN della controparte conta l'IBAN, non il nome scritto dalla banca", () => {
    const a = mv("2026-12-01", -80, "ROSSI MARIO", { counterIban: "IT60 X054 2811 1010 0000 0123 456" });
    const b = mv("2026-12-01", -80, "Mario Rossi", { counterIban: "IT60X0542811101000000123456" });
    const other = mv("2026-12-01", -80, "Mario Rossi", { counterIban: "IT02A0300203280000000000001" });
    expect(duplicateTransfer(b, [a, b])?.id).toBe(a.id);
    expect(duplicateTransfer(other, [a, other])).toBeNull();
  });

  it("i pagamenti con carta, le entrate e i giroconti non sono bonifici doppi", () => {
    const card = (d: string) => mv(d, -12, "Esselunga", { info: { text: "PAGAMENTO POS ESSELUNGA" } });
    const c1 = card("2026-12-01");
    expect(duplicateTransfer(card("2026-12-01"), [c1])).toBeNull();
    const in1 = bon("2026-12-01", 150, "Mario Rossi");
    expect(duplicateTransfer(bon("2026-12-01", 150, "Mario Rossi"), [in1])).toBeNull();
    const own = bon("2026-12-01", -150, "Mario Rossi", { kind: "internal" });
    expect(duplicateTransfer(bon("2026-12-01", -150, "Mario Rossi", { kind: "internal" }), [own])).toBeNull();
  });

  it("il messaggio dice chi, quanto, quando e cosa fare", () => {
    const a = bon("2026-12-02", -150, "Mario Rossi");
    const b = bon("2026-12-03", -150, "Mario Rossi", { account: "Fineco, Conto" });
    const text = duplicateMessage(b, a, today);
    expect(text).toContain("Bonifico doppio?");
    expect(text).toContain("150,00");
    expect(text).toContain("Mario Rossi");
    expect(text).toContain("ieri da BancoPosta, Conto");
    expect(text).toContain("oggi da Fineco, Conto");
  });
});
