import { describe, expect, it } from "vitest";
import { monthlyOf, recurringSaving, recurringSpending } from "@/lib/budget";
import { categorize } from "@/lib/categories";
import type { Movement } from "@/lib/flows";
import { payeeKey, payeeOf } from "@/lib/party";
import { subscriptions } from "@/lib/subscriptions";
import { forecastBalance } from "@/lib/forecast";

let n = 0;
const mv = (date: string, amount: number, party: string, text?: string, kind: Movement["kind"] = amount < 0 ? "out" : "in"): Movement => ({
  id: `c${n++}`, date, amount, currency: "EUR", party, account: "A", kind, ...(text ? { info: { text } } : {}),
});
const TODAY = "2026-12-15";

describe("chi riceve un bonifico", () => {
  it("si legge dalla causale, anche se la banca scrive solo il tipo di bonifico", () => {
    const t = "BONIFICO SEPA ISTANTANEO TRN PROVAXX CCTX0001 A rossi mariapia PER affitto";
    expect(payeeOf({ party: t.slice(0, 60), info: { text: t } })).toBe("rossi mariapia");
    expect(payeeOf({ party: "BONIFICO SEPA ISTANTANEO TRN CCTX02 BENEF. MARIO BIANCHI PER Ac" })).toBe("MARIO BIANCHI");
    expect(payeeOf({ party: "POSTAGIRO A rossi maria pia TRN EA2600PO160IT per affitto" })).toBe("rossi maria pia");
    expect(payeeOf({ party: "BONIFICO SEPA ISTANTANEO TRN X CCTX01 A rossi mariapia P" })).toBe("rossi mariapia");
    expect(payeeOf({ party: "COMMISSIONI BONIFICO A Mario Bianchi TRN EA1" })).toBeNull();
    expect(payeeOf({ party: "PAGAMENTO POS BAR A CASA" })).toBeNull();
  });

  it("lo stesso nome con o senza spazi è la stessa persona, e la causale dice la categoria", () => {
    const a = mv("2026-12-01", -10, "POSTAGIRO A rossi maria pia TRN EA1 per affitto"), b = mv("2026-12-01", -10, "BONIFICO SEPA ISTANTANEO TRN X A rossi mariapia PER saldo");
    expect(payeeKey(a)).toBe(payeeKey(b));
    expect(categorize(a)).toBe("casa");
    expect(categorize(b)).toBe("altro");
    expect(categorize(b, { rules: { "rossi maria pia": "casa" } })).toBe("casa");
  });
});

describe("impegni che tornano", () => {
  const rent = [
    mv("2026-09-04", -400, "POSTAGIRO A rossi mariapia TRN EA1 per affitto"), mv("2026-09-09", -50, "POSTAGIRO A rossi mariapia TRN EA2 per utenze"),
    mv("2026-10-08", -350, "POSTAGIRO A rossi maria pia TRN EA3 per affitto"), mv("2026-11-06", -520, "POSTAGIRO A rossi mariapia TRN EA4 per mese"),
    mv("2026-12-07", -380, "BONIFICO SEPA ISTANTANEO TRN X CCTX1 A rossi mariapia PER affitto"),
  ];

  it("l'affitto con importi diversi è una stima", () => {
    const rec = recurringSpending(rent, TODAY);
    expect(rec).toHaveLength(1);
    expect(rec[0]).toMatchObject({ party: "Rossi Mariapia", estimated: true, amount: 415, next: "2027-01-07", category: "casa", months: 4 });
  });

  it("bonifici ogni tanto o molto diversi alla stessa persona non sono un impegno", () => {
    expect(recurringSpending([rent[0], rent[2]], "2026-10-20")).toHaveLength(0);
    expect(recurringSpending([mv("2026-10-05", -30, "POSTAGIRO A luca verdi TRN 1"), mv("2026-11-05", -300, "POSTAGIRO A luca verdi TRN 2"), mv("2026-12-05", -90, "POSTAGIRO A luca verdi TRN 3")], TODAY)).toHaveLength(0);
  });

  it("un aumento oltre il 10% non fa sparire l'abbonamento e si vede il prezzo di prima", () => {
    const m = [mv("2026-09-10", -10, "Streamix"), mv("2026-10-10", -10, "Streamix"), mv("2026-11-10", -10, "Streamix"), mv("2026-12-10", -11.01, "Streamix"),
      mv("2026-10-03", -9, "Negoziapp"), mv("2026-11-03", -9, "Negoziapp"), mv("2026-12-03", -9, "Negoziapp"), mv("2026-10-04", -2, "Negoziapp"), mv("2026-11-04", -2, "Negoziapp"), mv("2026-12-04", -2, "Negoziapp")];
    const s = subscriptions(m, TODAY);
    expect(s.items.find((x) => x.party === "Streamix")).toMatchObject({ amount: 11.01, previous: 10, changedAt: "2026-12-10", months: 4 });
    expect(s.raised).toHaveLength(1);
    expect(s.items.filter((x) => x.party === "Negoziapp").map((x) => x.amount)).toEqual([9, 2]);
  });

  it("chiuso: sparisce, e torna solo se addebita ancora", () => {
    const m = [mv("2026-10-10", -20, "Streamix"), mv("2026-11-10", -20, "Streamix"), mv("2026-12-10", -20, "Streamix")];
    expect(recurringSpending(m, TODAY, { closed: { "streamix:20": "2026-12-14" } })).toHaveLength(0);
    expect(recurringSpending(m, TODAY, { closed: { streamix: "9999-12-31" } })).toHaveLength(0);
    expect(recurringSpending(m, TODAY, { closed: { "streamix:20": "2026-12-01" } })).toHaveLength(1);
  });

  it("bollette ogni due mesi e premi annuali", () => {
    const m = [mv("2026-06-12", -60, "Enel energia"), mv("2026-08-11", -80, "Enel energia"), mv("2026-10-12", -70, "Enel energia"), mv("2026-12-11", -66, "Enel energia"),
      mv("2025-12-01", -300, "Assicurazione Prova"), mv("2026-12-02", -320, "Assicurazione Prova"), mv("2025-12-05", -50, "Giocattoli Prova"), mv("2026-12-05", -50, "Giocattoli Prova")];
    const rec = recurringSpending(m, TODAY);
    expect(rec.map((r) => [r.party, r.every, r.next])).toEqual([["Assicurazione Prova", 12, "2027-12-02"], ["Enel energia", 2, "2027-02-11"]]);
    expect(monthlyOf(rec[1])).toBeCloseTo(68 / 2);
    expect(rec[1].estimated).toBe(true);
  });

  it("il piano di accumulo e l'accantonamento sono risparmio, non spese", () => {
    const m = [mv("2026-10-09", -50, "Anna Neri", "DOMICILIAZIONE", "invest"), mv("2026-10-30", -50, "Anna Neri", undefined, "invest"), mv("2026-11-30", -50, "Anna Neri", undefined, "invest"),
      mv("2026-09-28", -120, "BONIFICO SEPA A Anna Neri", undefined, "invest"), mv("2026-10-28", -120, "BONIFICO SEPA A Anna Neri", undefined, "invest"), mv("2026-11-26", -120, "BONIFICO SEPA A Anna Neri", undefined, "invest")];
    expect(recurringSpending(m, TODAY)).toHaveLength(0);
    expect(recurringSaving(m, TODAY).map((r) => [r.amount, r.next])).toEqual([[120, "2026-12-26"], [50, "2026-12-30"]]);
    // Messi da parte già di più nello stesso mese: quello di dicembre è fatto
    const more = [...m, mv("2026-12-14", -900, "BONIFICO SEPA A Anna Neri", undefined, "invest")];
    expect(recurringSaving(more, TODAY).find((r) => r.amount === 120)?.next).toBe("2027-01-26");
  });

  it("la previsione del saldo toglie anche l'affitto stimato, una volta sola", () => {
    const f = forecastBalance({ start: 2000, today: TODAY, moves: rent, cards: [], manual: [] });
    expect(f.events.filter((e) => e.amount < 0)).toEqual([{ date: "2027-01-07", label: "Rossi Mariapia (stima)", amount: -415, kind: "fissa" }]);
    expect(f.daily).toBe(0);
  });
});
