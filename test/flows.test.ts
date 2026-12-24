import { describe, expect, it } from "vitest";
import { averageMonth, classify, classifyMove, monthlyFlows, ownPattern, pairArrivals, topSpending, type Movement } from "@/lib/flows";
import { categorize } from "@/lib/categories";
import type { PeriodCfg } from "@/lib/period";

const mv = (date: string, amount: number, party: string, kind = classify(amount, party, null, new Set())): Movement => ({
  id: `${date}${party}${amount}`, date, amount, currency: "EUR", party, account: "Banca, Conto", kind,
});

describe("movimenti", () => {
  it("classifica giroconti, investimenti, entrate e uscite", () => {
    const own = new Set(["IT60X0542811101000000123456"]);
    expect(classify(-100, "Mario", "IT60 X054 2811 1010 0000 0123 456", own)).toBe("internal");
    expect(classify(-300, "Scalable Capital GmbH", null, own)).toBe("invest");
    expect(classify(-300, "Trade Republic Bank", null, own)).toBe("invest");
    expect(classify(1500, "Stipendio ACME", null, own)).toBe("in");
    expect(classify(-40, "Esselunga", null, own)).toBe("out");
    // Un negozio, non soldi messi da parte
    expect(classify(-5.98, "Risparmio Casa", null, own)).toBe("out");
    expect(classify(-1, "To Conto deposito senza vincoli", null, own)).toBe("invest");
  });
  it("addebito diretto a tuo nome = broker che preleva; commissioni = spese; nome al contrario = tuo conto", () => {
    const own = ownPattern("BancoPosta", ["BancoPosta", "Revolut", "BBVA"], ["Conto Corrente BancoPosta", "Alessandro Stapane"]);
    const none = new Set<string>();
    expect(classify(-50, "DOMICILIAZIONE (ADDEBITO DIRETTO SEPA) Alessandro Stapane CID.DE63MUC00001787612", null, none, own)).toBe("invest");
    expect(classify(-0.4, "COMMISSIONI DOMICILIAZIONE (ADDEBITO DIRETTO SEPA) Alessandro Stapane CID.DE63MU", null, none, own)).toBe("out");
    expect(classify(-1, "COMMISSIONI BONIFICO A Alessandro Stapane TRN EA26", null, none, own)).toBe("out");
    expect(classify(-100, "BONIFICO SEPA A Alessandro Stapane TRN EA26", null, none, own)).toBe("internal");
    expect(classify(-9.95, "DOMICILIAZIONE (ADDEBITO DIRETTO SEPA) FASTWEB SpA CID.IT83", null, none, own)).toBe("out");
    const bbva = ownPattern("BBVA", ["BancoPosta", "Revolut", "BBVA"], ["CONTO BBVA", "Alessandro Stapane"]);
    expect(classify(100, "STAPANE ALESSANDRO", null, none, bbva)).toBe("internal");
  });
  it("bonifico a te stesso per accantonamento = messo da parte, una volta sola", () => {
    const own = ownPattern("BancoPosta", ["BancoPosta", "Revolut", "BBVA"], ["Conto Corrente BancoPosta", "Alessandro Stapane"]);
    const ibans = new Set(["IT43X0000000000000000009809"]);
    // La causale tagliata a 80 caratteri nel nome, intera nel testo
    const party = "BONIFICO SEPA A Alessandro Stapane TRN EA26112691522694481600079660IT per accant";
    expect(classify(-100, party, null, ibans, own, `${party}onamento`)).toBe("invest");
    expect(classify(-100, "BONIFICO SEPA A Alessandro Stapane", null, ibans, own, "per accantonamento")).toBe("invest");
    expect(classify(-100, "Alessandro Stapane", "IT43 X000 0000 0000 0000 0009 809", ibans, own, "risparmio")).toBe("invest");
    expect(classify(-1, "COMMISSIONI BONIFICO A Alessandro Stapane", null, ibans, own, "per accantonamento")).toBe("out");
    // L'arrivo sull'altro conto resta giroconto
    const bbva = ownPattern("BBVA", ["BancoPosta", "Revolut", "BBVA"], ["CONTO BBVA", "Alessandro Stapane"]);
    expect(classify(100, "STAPANE ALESSANDRO", null, ibans, bbva, "per accantonamento")).toBe("internal");
    // Le ricariche senza causale restano giroconti
    expect(classify(-100, "PAGAMENTO POS Revolut**1640*", null, ibans, own)).toBe("internal");
  });
  it("somma per mese, esclude giroconti, calcola il tasso di risparmio", () => {
    const flows = monthlyFlows([
      mv("2026-08-27", 1500, "Stipendio"),
      mv("2026-08-28", -900, "Affitto"),
      mv("2026-08-29", -300, "Scalable Capital"),
      mv("2026-08-30", -200, "Giroconto", "internal"),
      mv("2026-09-27", 1500, "Stipendio"),
      mv("2026-09-28", -1200, "Affitto"),
    ]);
    expect(flows).toEqual([
      { month: "2026-08", income: 1500, spending: 900, invested: 300, saved: 300, balance: 300, rate: 0.2 },
      { month: "2026-09", income: 1500, spending: 1200, invested: 0, saved: 0, balance: 300, rate: 0 },
    ]);
  });
  it("media: solo mesi completi, salta il primo se ce ne sono altri", () => {
    const flows = monthlyFlows([
      mv("2026-06-25", 100, "Stipendio"),
      mv("2026-07-25", 1000, "Stipendio"),
      mv("2026-08-25", 2000, "Stipendio"),
      mv("2026-10-02", 5000, "Stipendio"),
    ]);
    expect(averageMonth(flows, "2026-10")).toEqual({ income: 1500, spending: 0, saved: 0, balance: 1500, months: 2 });
  });
  it("dove vanno i soldi: per controparte, dal più grande", () => {
    const top = topSpending([mv("2026-10-01", -10, "Bar"), mv("2026-10-02", -15, "bar"), mv("2026-10-03", -20, "Esselunga"), mv("2026-09-01", -99, "Vecchio")], "2026-09-15");
    expect(top).toEqual([
      { party: "Bar", total: 25, count: 2 },
      { party: "Esselunga", total: 20, count: 1 },
    ]);
  });
});

describe("propri conti riconosciuti dal testo", () => {
  const banks = ["BancoPosta", "BBVA", "Revolut"];
  const labels = ["Conto Corrente BancoPosta", "CONTO BBVA", "Mario Rossi"];
  it("ricarica Revolut da BancoPosta e bonifico a sé stessi sono giroconti", () => {
    const own = ownPattern("BancoPosta", banks, labels);
    expect(classify(-300, "PAGAMENTO POS Revolut**1640* 10/10/2026", null, new Set(), own)).toBe("internal");
    expect(classify(-100, "Bonifico a Mario Rossi", null, new Set(), own)).toBe("internal");
    expect(classify(-40, "Esselunga", null, new Set(), own)).toBe("out");
  });
  it("da Revolut, i soldi arrivati da Poste sono giroconti", () => {
    const own = ownPattern("Revolut", banks, labels);
    expect(classify(300, "Top-up by *1234", null, new Set(), own)).toBe("internal");
    expect(classify(300, "Poste Italiane", null, new Set(), own)).toBe("internal");
    expect(classify(1500, "Stipendio ACME", null, new Set(), own)).toBe("in");
  });
});

describe("bonifico a un tuo conto: conta nel giorno in cui arriva", () => {
  const out = (id: string, date: string, amount = -100): Movement => ({ id, date, amount, currency: "EUR", party: "BONIFICO SEPA A Alessandro Stapane", account: "BancoPosta, Conto", kind: "invest", toOwn: true });
  const arr = (id: string, date: string, amount = 100, account = "BBVA, CONTO BBVA"): Movement => ({ id, date, amount, currency: "EUR", party: "STAPANE ALESSANDRO", account, kind: "internal" });

  it("prende l'arrivo dello stesso importo su un altro conto entro 5 giorni, uno per bonifico", () => {
    const moves = pairArrivals([out("a", "2026-10-28"), arr("x", "2026-10-29"), out("b", "2026-11-26"), arr("y", "2026-11-27"), out("c", "2026-12-01"), arr("z", "2026-12-01")]);
    expect(moves.find((m) => m.id === "a")?.arrived).toBe("2026-10-29");
    expect(moves.find((m) => m.id === "b")?.arrived).toBe("2026-11-27");
    expect(moves.find((m) => m.id === "c")?.arrived).toBeUndefined(); // stesso giorno: niente da spostare
    expect(moves.find((m) => m.id === "x")?.arrived).toBeUndefined();
  });

  it("niente arrivo se l'importo, il conto o i giorni non tornano", () => {
    const moves = pairArrivals([out("a", "2026-11-01"), arr("x", "2026-11-02", 99), arr("y", "2026-11-02", 100, "BancoPosta, Conto"), arr("z", "2026-11-10")]);
    expect(moves[0].arrived).toBeUndefined();
  });

  it("due bonifici vicini prendono un arrivo ciascuno, dal più vecchio", () => {
    const moves = pairArrivals([out("b", "2026-11-03"), out("a", "2026-11-02"), arr("x", "2026-11-03"), arr("y", "2026-11-04")]);
    expect(moves.find((m) => m.id === "a")?.arrived).toBe("2026-11-03");
    expect(moves.find((m) => m.id === "b")?.arrived).toBe("2026-11-04");
  });

  it("con il mese dal 27 al 26 il bonifico del 26 va nel mese dopo, quando arriva", () => {
    const P27: PeriodCfg = { start: 27, weekend: false };
    const moves = pairArrivals([
      { ...arr("s1", "2026-10-27", 1900, "BancoPosta, Conto"), party: "Stipendio", kind: "in" },
      out("a", "2026-10-28"), arr("x", "2026-10-29"),
      out("b", "2026-11-26"), arr("y", "2026-11-27"),
    ]);
    const flows = monthlyFlows(moves, P27);
    expect(flows.map((f) => [f.month, f.saved])).toEqual([["2026-11", 100], ["2026-12", 100]]);
    expect(flows[0]).toMatchObject({ income: 1900, saved: 100, balance: 1800, rate: 100 / 1900 });
  });
});

describe("conto di un broker e negozi con nomi da risparmio", () => {
  const at = (amount: number, party: string, text?: string, bank = "Trade Republic") => classifyMove(amount, party, null, new Set(), null, text, bank).kind;

  it("i movimenti senza descrizione di un broker non sono entrate né spese", () => {
    expect(at(35, "Movimento")).toBe("internal");
    expect(at(12.5, "Savings plan execution")).toBe("internal");
    expect(at(-40, "Movimento")).toBe("invest");
  });

  it("interessi e dividendi restano entrate, i pagamenti con un nome restano spese", () => {
    expect(at(1.2, "Interest payment")).toBe("in");
    expect(at(3, "Movimento", "Dividendo ETF Prova")).toBe("in");
    expect(at(-9, "Conad")).toBe("out");
    expect(at(35, "Movimento", undefined, "Banca Prova")).toBe("in");
  });

  it("un negozio con 'risparmio' nel nome è una spesa, un piano di risparmio no", () => {
    expect(at(-20, "Risparmio Casa", undefined, "Revolut")).toBe("out");
    expect(at(-20, "PAGAMENTO POS RISPARMIO CASA PROVA", undefined, "BancoPosta")).toBe("out");
    expect(at(-20, "Piano di risparmio", undefined, "Revolut")).toBe("invest");
    expect(at(-20, "Versamento su libretto risparmio", undefined, "BancoPosta")).toBe("invest");
    expect(categorize({ party: "Risparmio Casa", amount: -20, currency: "EUR" })).toBe("shopping");
  });
});
