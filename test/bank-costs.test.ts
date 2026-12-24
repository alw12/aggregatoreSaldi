import { describe, expect, it } from "vitest";
import type { Movement } from "@/lib/flows";
import { bankCosts, costItem, isCostRefund } from "@/lib/bank-costs";
import { categorize } from "@/lib/categories";

let n = 0;
const mv = (date: string, amount: number, party: string, account = "BancoPosta, Conto Corrente BancoPosta"): Movement => ({
  id: `m${n++}`,
  date,
  amount,
  currency: "EUR",
  party,
  account,
  kind: amount >= 0 ? "in" : "out",
});

// Tre mesi di BancoPosta come nei movimenti veri: canone 2 € con 1 € di cashback, bonifico 1 €, domiciliazione 0,40 €
const months = ["2026-09", "2026-10", "2026-11"];
const moves: Movement[] = [
  mv("2026-09-13", -30, "Spesa iniziale"),
  ...months.flatMap((m) => [
    mv(`${m}-17`, -2, `CANONE CONTO Relativo a ${m}`),
    mv(`${m}-17`, 1, `CASHBACK SCONTI CANONE CONTO RELATIVO A ${m}`),
    mv(`${m}-28`, -1, "COMMISSIONI BONIFICO A Mario Rossi"),
    mv(`${m}-28`, -100, "BONIFICO A Mario Rossi"),
    mv(`${m}-02`, -0.4, "COMMISSIONI DOMICILIAZIONE (ADDEBITO DIRETTO SEPA) Mario Rossi"),
    mv(`${m}-02`, -30, "DOMICILIAZIONE (ADDEBITO DIRETTO SEPA) Iliad"),
    mv(`${m}-05`, -45, "Bonifico a Mario Rossi", "BBVA, Cuenta"),
    mv(`${m}-06`, -12.99, "ADDEBITO DIRETTO SEPA Netflix", "BBVA, Cuenta"),
  ]),
];

describe("costo dei conti", () => {
  it("riconosce le voci e i cashback", () => {
    expect(costItem(mv("2026-12-01", -2, "CANONE CONTO Relativo a Ottobre 2026"))).toBe("canone");
    expect(costItem(mv("2026-12-01", -1, "COMMISSIONI BONIFICO A Mario Rossi"))).toBe("bonifico");
    expect(costItem(mv("2026-12-01", -0.4, "COMMISSIONI DOMICILIAZIONE (ADDEBITO DIRETTO SEPA) Mario Rossi"))).toBe("domiciliazione");
    expect(costItem(mv("2026-12-01", -8.55, "IMPOSTA DI BOLLO E/C"))).toBe("bollo");
    expect(costItem(mv("2026-12-01", -2, "COMMISSIONE PRELIEVO ATM altra banca"))).toBe("prelievo");
    expect(costItem(mv("2026-12-01", -30, "Esselunga"))).toBeNull();
    expect(isCostRefund(mv("2026-12-01", 1, "Cashback Sconti Canone Conto Relativo A Ottobre 2026"))).toBe(true);
    expect(categorize(mv("2026-12-01", -0.4, "COMMISSIONI DOMICILIAZIONE (ADDEBITO DIRETTO SEPA) Mario Rossi"))).toBe("banca");
  });

  it("costo annuo per banca e voce, canone al netto del cashback, e suggerimenti", () => {
    const c = bankCosts(moves, "2026-12-12", ["BancoPosta", "BBVA", "Revolut"]);
    const bp = c.banks[0];
    expect(bp.bank).toBe("BancoPosta");
    expect(bp.lines.map((l) => [l.item, l.count, l.total])).toEqual([
      ["bonifico", 3, 3],
      ["canone", 3, 3],
      ["domiciliazione", 3, 1.2],
    ]);
    expect(bp.refunds).toBe(3);
    expect(bp.total).toBe(7.2);
    // Dal 2 settembre al 12 dicembre: 102 giorni, 3,4 mesi
    expect(c.months).toBe(3.4);
    expect(bp.yearly).toBeCloseTo(7.2 * (12 / (102 / 30.44)), 1);
    expect(c.banks.find((b) => b.bank === "BBVA")).toMatchObject({ total: 0, ops: { bonifico: 3, domiciliazione: 3 } });
    expect(c.banks.find((b) => b.bank === "Revolut")).toMatchObject({ total: 0, lines: [] });
    const items = c.suggestions.map((s) => [s.item, s.from, s.to]);
    expect(items).toContainEqual(["bonifico", "BancoPosta", "BBVA"]);
    expect(items).toContainEqual(["domiciliazione", "BancoPosta", "BBVA"]);
    // Ci passano gli addebiti diretti e il canone è di pochi euro: chiuderlo non si propone
    expect(items).not.toContainEqual(["canone", "BancoPosta", "BBVA"]);
    expect(c.suggestions.find((s) => s.item === "domiciliazione")!.text).toContain("sposta lì le domiciliazioni");
  });

  it("niente suggerimento se nessun altro conto fa quell'operazione gratis", () => {
    const only = moves.filter((m) => m.account.startsWith("BancoPosta"));
    expect(bankCosts(only, "2026-12-12").suggestions).toEqual([]);
  });
});
