import { describe, expect, it } from "vitest";
import { addedCards, cardBills, cardMonths, cardSpending, isCardBill, paidWithCard } from "@/lib/card-spend";
import { cardOf } from "@/lib/move-details";
import type { Movement } from "@/lib/flows";

let n = 0;
const mv = (date: string, amount: number, party: string, text?: string, over: Partial<Movement> = {}): Movement => ({
  id: `a:${n++}`,
  date,
  amount,
  currency: "EUR",
  party,
  account: "Intesa Sanpaolo, Conto corrente",
  kind: amount > 0 ? "in" : "out",
  info: text ? { text } : undefined,
  ...over,
});
const pos = (date: string, amount: number, shop: string, last4: string) =>
  mv(date, amount, shop, `PAGAMENTO POS ${shop.toUpperCase()} ${date.slice(8)}/${date.slice(5, 7)}/${date.slice(0, 4)} 18.30 MILANO Op.1 carta ****${last4}`);

const today = "2026-12-21";

describe("ultime 4 cifre della carta", () => {
  it("dai formati delle causali", () => {
    expect(cardOf("PAGAMENTO POS BAR 28/11/2026 21.04 VINCI Op.1 carta ****1234")).toBe("1234");
    expect(cardOf("Acquisto carta **** 9876 Amazon")).toBe("9876");
    expect(cardOf("CARTA XXXX XXXX XXXX 4821 ESSELUNGA")).toBe("4821");
    expect(cardOf("Bonifico a Mario Op. 123456")).toBeNull();
  });
});

describe("speso per carta", () => {
  it("raggruppa per ultime 4 cifre e conta il mese in corso", () => {
    const moves = [
      pos("2026-12-02", -50, "Esselunga", "4821"),
      pos("2026-12-10", -20, "Bar Centrale", "4821"),
      pos("2026-12-12", -30, "Esselunga", "4821"),
      pos("2026-11-15", -100, "Zara", "4821"),
      pos("2026-12-05", -60, "ENI Station", "7730"),
      mv("2026-12-01", -750, "Affitto via Roma", "Bonifico affitto dicembre"),
    ];
    const [a, b] = cardSpending(moves, { today });
    expect(a).toMatchObject({ key: "4821", current: 100, previous: 100, count: 3 });
    expect(a.top[0]).toEqual({ name: "Esselunga", amount: 80, count: 2 });
    expect(b).toMatchObject({ key: "7730", current: 60, previous: 0 });
    expect(a.months.map((m) => m.key)).toEqual(cardMonths(today, 6));
  });

  it("i rimborsi sulla stessa carta tolgono dallo speso; i prelievi stanno a parte", () => {
    const moves = [
      pos("2026-12-02", -80, "Zara", "4821"),
      mv("2026-12-09", 30, "Zara", "STORNO PAGAMENTO POS ZARA carta ****4821"),
      mv("2026-12-03", -100, "Prelievo", "PRELIEVO BANCOMAT 03/12/2026 carta ****4821"),
    ];
    const [a] = cardSpending(moves, { today });
    expect(a).toMatchObject({ current: 50, refunds: 30, cash: 100, count: 1 });
  });

  it("niente stornati, giroconti, addebiti dell'estratto conto né altre valute", () => {
    const skip = pos("2026-12-02", -40, "Coop", "4821");
    const moves = [
      skip,
      pos("2026-12-03", -10, "Coop", "4821"),
      mv("2026-12-15", -432, "AMERICAN EXPRESS", "Addebito estratto conto carta ****1006"),
      pos("2026-12-04", -99, "Shop", "4821"),
    ];
    moves[3].currency = "USD";
    const [a, ...rest] = cardSpending(moves, { today, exclude: new Set([skip.id]) });
    expect(a.current).toBe(10);
    expect(rest).toEqual([]);
  });

  it("la media usa solo i mesi interi da quando la carta compare", () => {
    const moves = [pos("2026-10-10", -90, "A", "1111"), pos("2026-11-10", -30, "A", "1111"), pos("2026-12-10", -5, "A", "1111")];
    expect(cardSpending(moves, { today })[0].average).toBe(60);
  });

  it("senza numero: un gruppo per conto, solo se richiesto", () => {
    const moves = [mv("2026-12-04", -25, "Bar", "PAGAMENTO POS BAR CENTRALE 04/12/2026"), mv("2026-12-05", -10, "Netflix.com", "Netflix.com")];
    expect(cardSpending(moves, { today })).toEqual([]);
    const [g] = cardSpending(moves, { today, withoutNumber: true });
    expect(g).toMatchObject({ key: "conto:Intesa Sanpaolo, Conto corrente", last4: null, current: 35, online: 10 });
  });
});

describe("addebiti delle carte di credito", () => {
  const amex = { id: "c1", name: "Amex Oro Aziendale", last4: "1006" };
  const visa = { id: "c2", name: "Visa BBVA", last4: null };

  it("per nome della carta, mese per mese", () => {
    const moves = [
      mv("2026-12-15", -432.1, "AMERICAN EXPRESS EUROPE"),
      mv("2026-11-15", -380, "AMERICAN EXPRESS EUROPE"),
      mv("2026-12-10", -120, "BBVA addebito carta Visa"),
      pos("2026-12-11", -15, "Visa shop", "2222"),
    ];
    const [a, v] = cardBills(moves, [amex, visa], { today });
    expect(a.months.at(-1)!.spent).toBe(432.1);
    expect(a.months.at(-2)!.spent).toBe(380);
    expect(a.last).toEqual({ date: "2026-12-15", amount: 432.1 });
    expect(v.months.at(-1)!.spent).toBe(120);
  });

  it("con una sola carta prende ogni addebito di carta di credito", () => {
    const [a] = cardBills([mv("2026-12-15", -200, "NEXI PAYMENTS")], [amex], { today });
    expect(a.months.at(-1)!.spent).toBe(200);
    expect(isCardBill(pos("2026-12-01", -5, "Bar", "1006"))).toBe(false);
  });
});

describe("carte aggiunte da te", () => {
  it("restano quelle con un nome che non si vedono ancora nei pagamenti né tra le carte di credito", () => {
    const names = { "4821": "Bancomat", "7730": "Postepay", "1005": "Amex" };
    const added = addedCards(names, ["4821"], [{ last4: "1005" }, { last4: null }]);
    expect(added).toEqual([{ last4: "7730", name: "Postepay" }]);
  });

  it("ignorano chiavi che non sono 4 cifre e nomi vuoti, in ordine di nome", () => {
    const added = addedCards({ "12": "X", "2222": "", "3333": "Zeta", "4444": "Alfa" }, [], []);
    expect(added).toEqual([
      { last4: "4444", name: "Alfa" },
      { last4: "3333", name: "Zeta" },
    ]);
  });
});

describe("carta collegata a un conto (la banca non scrive le cifre, es. Revolut)", () => {
  const REV = "Revolut, Mario Rossi";
  const rev = (date: string, amount: number, party: string, over: Partial<Movement> = {}) => mv(date, amount, party, undefined, { account: REV, ...over });
  const linked = { [REV]: "7981" };

  it("i pagamenti del conto senza numero vanno alla carta collegata", () => {
    const moves = [
      rev("2026-12-19", -50.1, "Zara 17031"),
      rev("2026-12-19", -9.8, "Bim Firenze Gigli"),
      rev("2026-11-20", -20, "Lidl 1666"),
      rev("2026-12-18", 300, "Apple Pay Top-Up by *8043", { kind: "internal" }),
      pos("2026-12-05", -60, "ENI Station", "4821"),
    ];
    const cards = cardSpending(moves, { today, linked, withoutNumber: true });
    const r = cards.find((c) => c.key === "7981")!;
    expect(r).toMatchObject({ last4: "7981", account: REV, current: 59.9, previous: 20, count: 2 });
    expect(cards.some((c) => c.key.startsWith("conto:"))).toBe(false);
  });

  it("le entrate senza segno di carta (bonifici ricevuti) non diventano rimborsi; bonifici e addebiti diretti restano fuori", () => {
    const moves = [
      rev("2026-12-10", -30, "Esselunga"),
      rev("2026-12-11", 25, "Luca Bianchi"),
      rev("2026-12-12", -100, "Affitto", { info: { text: "Bonifico SEPA affitto" } }),
      rev("2026-12-13", -40, "Enel", { info: { text: "Addebito diretto SDD Enel" } }),
      rev("2026-12-14", 10, "Esselunga", { info: { text: "Rimborso pagamento carta Esselunga" } }),
    ];
    const [r] = cardSpending(moves, { today, linked });
    expect(r).toMatchObject({ key: "7981", current: 20, refunds: 10, count: 1 });
  });

  it("paidWithCard dice con quale carta è stato pagato un movimento, numero o conto collegato", () => {
    expect(paidWithCard(pos("2026-12-05", -60, "ENI", "4821"), linked)).toBe("4821");
    expect(paidWithCard(rev("2026-12-19", -9.8, "Bim"), linked)).toBe("7981");
    expect(paidWithCard(rev("2026-12-11", 25, "Luca Bianchi"), linked)).toBeNull();
    expect(paidWithCard(rev("2026-12-19", -9.8, "Bim"), {})).toBeNull();
    // La ricarica del conto con un'altra carta è un giroconto, non un pagamento con la carta collegata
    expect(paidWithCard(rev("2026-12-18", 300, "Apple Pay Top-Up by *8043", { kind: "internal" }), linked)).toBeNull();
  });
});
