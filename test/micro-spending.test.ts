import { describe, expect, it } from "vitest";
import type { Movement } from "@/lib/flows";
import { findOddities, microCfg, microSpending, MICRO_DEFAULT } from "@/lib/anomalies";

let n = 0;
const mv = (date: string, amount: number, party: string, extra: Partial<Movement> = {}): Movement => ({ id: `m${n++}`, date, amount: -amount, currency: "EUR", party, account: "BancoPosta, Conto", kind: "out", ...extra });
const today = "2026-12-12";

// Il caso vero: una decina di spesine da 1 a 14 € in 11 giorni tra Coop e Conad City
const spesine = [
  mv("2026-12-02", 3.2, "COOP FIRENZE"),
  mv("2026-12-03", 7.9, "CONAD CITY"),
  mv("2026-12-04", 1.5, "COOP FIRENZE"),
  mv("2026-12-06", 13.8, "CONAD CITY"),
  mv("2026-12-07", 4.4, "COOP FIRENZE"),
  mv("2026-12-08", 9.1, "CONAD CITY"),
  mv("2026-12-09", 2.6, "COOP FIRENZE"),
  mv("2026-12-10", 11.3, "CONAD CITY"),
  mv("2026-12-11", 5.0, "COOP FIRENZE"),
  mv("2026-12-12", 6.7, "CONAD CITY"),
];

describe("micro-spese", () => {
  it("le spesine della settimana nella categoria Spesa, con conteggio e totale", () => {
    const out = microSpending(spesine, today);
    expect(out).toHaveLength(1);
    // Ultimi 7 giorni (dal 6 al 12): 7 acquisti
    expect(out[0]).toMatchObject({ kind: "micro", count: 7, total: 52.9, category: "spesa" });
    expect(out[0].text.replace(/\s/g, " ")).toContain("Spesa: 7 acquisti sotto 15,00 € in 7 giorni, 52,90 € in tutto (Conad City, Coop Firenze)");
    expect(out[0].key).toMatch(/^odd:micro:cat:spesa:\d+$/);
    // E nelle cose strane
    expect(findOddities(spesine, today).some((o) => o.kind === "micro")).toBe(true);
    expect(findOddities(spesine, today, {}, null).some((o) => o.kind === "micro")).toBe(false);
  });

  it("sotto la soglia nessun avviso; soglie configurabili", () => {
    const few = spesine.slice(-3);
    expect(microSpending(few, today)).toEqual([]);
    expect(microSpending(few, today, {}, { count: 3, max: 15, days: 7 })).toHaveLength(1);
    expect(microSpending(spesine, today, {}, { count: 4, max: 5, days: 7 })).toEqual([]);
  });

  it("per negozio quando la categoria non basta, mai per commissioni, bollette o spese una tantum", () => {
    const bar = [1, 2, 3, 4].map((d) => mv(`2026-12-${String(8 + d).padStart(2, "0")}`, 1.2, "Bar Sport"));
    const out = microSpending(bar, today);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ count: 4, category: "ristoranti" });
    const fees = [1, 2, 3, 4].map((d) => mv(`2026-12-0${d + 5}`, 0.4, "COMMISSIONI DOMICILIAZIONE (ADDEBITO DIRETTO SEPA)"));
    expect(microSpending(fees, today)).toEqual([]);
    expect(microSpending(spesine.map((m) => ({ ...m, oneOff: true })), today)).toEqual([]);
  });

  it("configurazione: valori assurdi tornano ai predefiniti", () => {
    expect(microCfg(null)).toEqual(MICRO_DEFAULT);
    expect(microCfg({ count: 1, max: 20, days: 99 })).toEqual({ count: 4, max: 20, days: 7 });
  });
});
