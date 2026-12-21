import { describe, expect, it } from "vitest";
import type { Movement } from "@/lib/flows";
import { averageMonth, monthlyFlows } from "@/lib/flows";
import { creditStatuses, ledgerByPerson, parsePeople, splitShares, type Credit } from "@/lib/credits";
import { adjustMoves, countMode, isOneOffTag, ONE_OFF_TAG, reversals } from "@/lib/analysis";
import { budgetLines, forecastMonth, runway, usualByCategory } from "@/lib/budget";
import { spendingByCategory } from "@/lib/categories";
import { monthReport } from "@/lib/report";
import { findOddities } from "@/lib/anomalies";

let n = 0;
const mv = (date: string, amount: number, party: string, extra: Partial<Movement> = {}): Movement => ({
  id: `m${n++}`,
  date,
  amount,
  currency: "EUR",
  party,
  account: "BancoPosta, Conto",
  kind: amount >= 0 ? "in" : "out",
  ...extra,
});
const credit = (person: string, amount: number, m: Movement | null, extra: Partial<Credit> = {}): Credit => ({
  id: `c${n++}`,
  person,
  amount,
  date: m?.date ?? "2026-12-01",
  note: null,
  moveId: m?.id ?? null,
  party: m?.party ?? null,
  createdAt: "2026-12-01T10:00:00Z",
  closed: null,
  ...extra,
});

describe("spese divise", () => {
  it("quote in parti uguali, in percentuale e a importi fissi", () => {
    expect(splitShares(9, parsePeople("Domenico, Antonio"), "uguale")).toEqual([
      { person: "Domenico", amount: 3 },
      { person: "Antonio", amount: 3 },
    ]);
    expect(splitShares(10, parsePeople("Domenico, Antonio"), "uguale").map((s) => s.amount)).toEqual([3.33, 3.33]);
    expect(splitShares(20, parsePeople("Domenico 30, Antonio 25%"), "percentuale")).toEqual([
      { person: "Domenico", amount: 6 },
      { person: "Antonio", amount: 5 },
    ]);
    expect(splitShares(20, parsePeople("Domenico: 4,50; Antonio 5"), "importo").map((s) => s.amount)).toEqual([4.5, 5]);
  });

  it("errori: nessuno, quote mancanti o oltre la spesa", () => {
    expect(() => splitShares(10, [], "uguale")).toThrow(/con chi/);
    expect(() => splitShares(10, parsePeople("Domenico"), "percentuale")).toThrow(/percentuale/);
    expect(() => splitShares(10, parsePeople("Domenico 60, Antonio 50"), "percentuale")).toThrow(/100%/);
    expect(() => splitShares(10, parsePeople("Domenico 11"), "importo")).toThrow(/superano/);
  });
});

describe("rimborsi e registro per persona", () => {
  const today = "2026-12-12";
  const caffe = mv("2026-12-01", -12, "Bim Caffè");
  const cena = mv("2026-12-03", -60, "Pizzeria");
  const bonifico = mv("2026-12-08", 20, "BONIFICO DA DOMENICO ROSSI");

  it("i rimborsi a mano (contanti) contano prima dei bonifici e possono essere parziali", () => {
    const c1 = credit("Domenico Rossi", 4, caffe, { payments: [{ date: "2026-12-02", amount: 4, how: "contanti" }] });
    const c2 = credit("Domenico Rossi", 20, cena, { payments: [{ date: "2026-12-04", amount: 5, how: "contanti" }] });
    const c3 = credit("Antonio", 4, caffe);
    const st = creditStatuses([c1, c2, c3], [caffe, cena, bonifico], today);
    const s1 = st.find((s) => s.credit.id === c1.id)!;
    const s2 = st.find((s) => s.credit.id === c2.id)!;
    expect(s1.settled).toBe(true);
    expect(s1.repaid).toEqual([]);
    // Al secondo credito mancavano 15: il bonifico da 20 ne copre 15
    expect(s2).toMatchObject({ received: 20, remaining: 0, settled: true, manualReceived: 5, repaidParts: [15] });
    const ledger = ledgerByPerson(st);
    expect(ledger[0]).toMatchObject({ person: "Antonio", lent: 4, returned: 0, remaining: 4, open: 1 });
    expect(ledger[1]).toMatchObject({ person: "Domenico Rossi", lent: 24, returned: 24, cash: 9, remaining: 0, open: 0, count: 2 });
  });

  it("i movimenti per le analisi contano solo la tua quota e tolgono le restituzioni", () => {
    const c1 = credit("Domenico Rossi", 20, cena);
    const c2 = credit("Antonio", 4, caffe);
    const moves = [bonifico, cena, caffe];
    const adj = adjustMoves(moves, creditStatuses([c1, c2], moves, today));
    // Il bonifico da 20 è tutta restituzione: sparisce dalle entrate
    expect(adj.find((m) => m.id === bonifico.id)).toBeUndefined();
    expect(adj.find((m) => m.id === cena.id)).toMatchObject({ amount: -40, gross: -60 });
    expect(adj.find((m) => m.id === caffe.id)).toMatchObject({ amount: -8, gross: -12 });
    const cats = spendingByCategory(adj, "2026-12-01", today);
    expect(cats.reduce((s, c) => s + c.total, 0)).toBe(48);
    expect(cats.reduce((s, c) => s + c.gross, 0)).toBe(72);
  });

  it("un'entrata che restituisce solo in parte resta per il resto; i crediti senza spesa non toccano le entrate", () => {
    const big = mv("2026-12-09", 50, "BONIFICO DA DOMENICO ROSSI");
    const c1 = credit("Domenico Rossi", 20, cena);
    const loose = credit("Antonio", 10, null);
    const ant = mv("2026-12-10", 10, "Antonio Verdi");
    const moves = [ant, big, cena];
    const adj = adjustMoves(moves, creditStatuses([c1, loose], moves, today));
    expect(adj.find((m) => m.id === big.id)).toMatchObject({ amount: 30, gross: 50 });
    expect(adj.find((m) => m.id === ant.id)).toEqual(ant);
  });
});

describe("spese una tantum", () => {
  // Tre mesi interi di shopping normale, poi un mese con i regali di compleanno
  const today = "2026-12-12";
  const moves: Movement[] = [
    mv("2026-08-01", 1500, "STIPENDIO"),
    mv("2026-09-01", 1500, "STIPENDIO"),
    mv("2026-10-01", 1500, "STIPENDIO"),
    mv("2026-11-01", 1500, "STIPENDIO"),
    mv("2026-12-01", 1500, "STIPENDIO"),
    mv("2026-08-10", -40, "Zalando"),
    mv("2026-09-10", -40, "Zalando"),
    mv("2026-10-10", -40, "Zalando"),
    mv("2026-11-10", -40, "Zalando"),
    mv("2026-11-15", -400, "Amazon regali"),
    mv("2026-12-05", -30, "Zalando"),
    mv("2026-12-07", -300, "Mediaworld regalo"),
  ];
  const giftIds = new Set([moves[9].id, moves[11].id]);
  const tagged = new Map([...giftIds].map((id) => [id, ["Regali"]]));
  const adj = adjustMoves(moves, [], tagged, ["regali"]);

  it("l'etichetta segnata (e sempre “Una tantum”) rende la spesa una tantum", () => {
    expect(isOneOffTag(ONE_OFF_TAG.toUpperCase(), [])).toBe(true);
    expect(isOneOffTag("Regali", ["regali"])).toBe(true);
    expect(isOneOffTag("Regali", [])).toBe(false);
    expect(adj.filter((m) => m.oneOff).map((m) => m.id).sort()).toEqual([...giftIds].sort());
  });

  it("conta nei totali ma non nella spesa abituale, nelle medie, nel tetto e nell'autonomia", () => {
    const usual = usualByCategory(adj, today);
    expect(usual.get("shopping")).toBe(40);
    expect(usualByCategory(moves, today).get("shopping")).toBeCloseTo(173.33, 2);
    const [line] = budgetLines(adj, { shopping: 100 }, today);
    expect(line).toMatchObject({ spent: 30, oneOff: 300, usual: 40 });
    const nov = monthlyFlows(adj).find((f) => f.month === "2026-11")!;
    expect(nov.spending).toBe(440);
    expect(nov.oneOff).toBe(400);
    expect(averageMonth(monthlyFlows(adj), "2026-12")!.spending).toBe(40);
    expect(runway(1000, 0, adj, today)!.monthly).toBe(40);
    const r = monthReport(adj, "2026-11", today);
    expect(r.totals).toMatchObject({ spending: 440, oneOff: 400 });
    expect(r.categories.find((c) => c.key === "shopping")).toMatchObject({ total: 440, oneOff: 400 });
    expect(forecastMonth(adj, today).spending.expected).toBeLessThan(forecastMonth(moves, today).spending.expected);
  });

  it("niente avviso di spesa insolita per una spesa una tantum", () => {
    const shop = [...Array(4)].map((_, i) => mv(`2026-0${6 + i}-02`, -20, "Coop"));
    const big = mv("2026-12-10", -200, "Coop");
    expect(findOddities([...shop, big], today).some((o) => o.kind === "insolita")).toBe(true);
    const once = adjustMoves([...shop, big], [], new Map([[big.id, ["Una tantum"]]]));
    expect(findOddities(once, today).some((o) => o.kind === "insolita")).toBe(false);
  });
});

describe("storni", () => {
  // L'affitto pagato due volte per sbaglio e poi restituito
  const affitto = mv("2026-12-07", -365.21, "POSTAGIRO A guerrieri deanna per Pag. Affitto");
  const doppio = mv("2026-12-07", -365.21, "BONIFICO SEPA ISTANTANEO A guerrieri deanna P");
  const rientro = mv("2026-12-11", 365.21, "BONIFICO SEPA ISTANTANEO DA DI LEONARDO ROSAR");
  const spesa = mv("2026-12-08", -40, "Esselunga");
  const all = [affitto, doppio, spesa, rientro];

  it("il movimento con l'etichetta Storno e il rientro che lo annulla non contano", () => {
    const tagged = new Map([[doppio.id, ["storno"]]]);
    expect(reversals(all, tagged)).toEqual(new Map([[doppio.id, rientro.id], [rientro.id, doppio.id]]));
    const adj = adjustMoves(all, [], tagged);
    expect(adj.map((m) => m.id)).toEqual([affitto.id, spesa.id]);
    expect(monthlyFlows(adj)[0]).toMatchObject({ income: 0, spending: 405.21 });
  });

  it("etichettato il rientro, con due uscite uguali lo stesso giorno non sceglie: conta solo il rientro", () => {
    const r = reversals(all, new Map([[rientro.id, ["Storno"]]]));
    expect(r).toEqual(new Map([[rientro.id, null]]));
    // Etichettati entrambi si annullano tra loro
    const both = reversals(all, new Map([[rientro.id, ["Storno"]], [doppio.id, ["Storno"]]]));
    expect(both.get(rientro.id)).toBe(doppio.id);
    expect(both.has(affitto.id)).toBe(false);
  });

  it("senza movimento opposto (altro conto, importo diverso o troppo lontano) esce solo quello etichettato", () => {
    const altrove = mv("2026-12-09", 365.21, "Rimborso", { account: "Revolut, Conto" });
    const tardi = mv("2027-01-20", 365.21, "Rimborso");
    const diverso = mv("2026-12-09", 300, "Rimborso");
    const r = reversals([doppio, altrove, tardi, diverso], new Map([[doppio.id, ["Storno"]]]));
    expect(r).toEqual(new Map([[doppio.id, null]]));
  });
});

describe("non contare", () => {
  it("un movimento segnato da non contare esce da solo, senza portarsi dietro l'opposto", () => {
    const spesa = mv("2026-12-03", -120, "Hotel trasferta");
    const rimborso = mv("2026-12-20", 120, "Hotel trasferta");
    const tags = new Map([[spesa.id, ["Non contare"]]]);
    expect(reversals([spesa, rimborso], tags)).toEqual(new Map([[spesa.id, null]]));
    expect(adjustMoves([spesa, rimborso], [], tags).map((m) => m.id)).toEqual([rimborso.id]);
  });

  it("come contare un movimento, dalle etichette", () => {
    expect(countMode([])).toBe("normale");
    expect(countMode(["Lisbona 2026", "una tantum"])).toBe("una-tantum");
    expect(countMode(["Viaggi"], ["viaggi"])).toBe("una-tantum");
    expect(countMode(["Una tantum", "Non contare"])).toBe("non-contare");
    expect(countMode(["Storno"])).toBe("non-contare");
  });
});
