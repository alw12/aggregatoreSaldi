import { describe, expect, it } from "vitest";
import { bondProgress, dueLabel, ringRatio, stackSegments, tickerOf } from "@/lib/screen-view";

describe("sigla della posizione", () => {
  it("dal simbolo, senza borsa o valuta", () => {
    expect(tickerOf({ id: "IE00B44Z5B48", symbol: "SPYI.DE", name: "SPDR MSCI ACWI IMI" })).toBe("SPYI");
    expect(tickerOf({ id: "BTC-EUR", symbol: "BTC-EUR", name: "Bitcoin" })).toBe("BTC");
  });
  it("senza simbolo: le iniziali del nome, al massimo 4", () => {
    expect(tickerOf({ id: "IE00BK5BQT80", symbol: null, name: "Vanguard FTSE All-World" })).toBe("VFA");
    expect(tickerOf({ id: "IE00B4L5Y983", symbol: null, name: "iShares Core MSCI World UCITS ETF" })).toBe("ICMW");
  });
  it("senza simbolo, un id che non è un ISIN è già la sigla", () => {
    expect(tickerOf({ id: "BTC", symbol: null, name: "Bitcoin" })).toBe("BTC");
    expect(tickerOf({ id: "ETH-EUR", symbol: null, name: "Ethereum" })).toBe("ETH");
  });
  it("senza simbolo né nome: le prime due lettere dell'id", () => {
    expect(tickerOf({ id: "IE00BK5BQT80", symbol: null, name: "" })).toBe("IE");
  });
});

describe("barra divisa", () => {
  it("toglie gli zeri, ordina dal più grande, quote che sommano a 1", () => {
    const s = stackSegments([
      { key: "a", label: "A", value: 30 },
      { key: "b", label: "B", value: 0 },
      { key: "c", label: "C", value: 70 },
    ]);
    expect(s.map((x) => [x.key, x.share])).toEqual([["c", 0.7], ["a", 0.3]]);
  });
  it("niente righe, niente segmenti", () => {
    expect(stackSegments([])).toEqual([]);
    expect(stackSegments([{ key: "a", label: "A", value: -5 }])).toEqual([]);
  });
});

describe("strada del buono verso la scadenza", () => {
  it("anno in corso su durata", () => {
    expect(bondProgress("2022-12-19", 12, "2026-12-19")).toEqual({ year: 5, of: 12, ratio: 4 / 12 });
    expect(bondProgress("2022-12-20", 12, "2026-12-19")).toEqual({ year: 4, of: 12, ratio: 3 / 12 });
  });
  it("senza durata non c'è strada", () => {
    expect(bondProgress("2022-12-19", null, "2026-12-19")).toBeNull();
  });
  it("oltre la scadenza resta all'ultimo anno, piena", () => {
    expect(bondProgress("2010-01-01", 10, "2026-12-19")).toEqual({ year: 10, of: 10, ratio: 1 });
  });
});

describe("quanto manca", () => {
  it("oggi, domani, tra N giorni, scaduta", () => {
    expect(dueLabel("2026-12-19", "2026-12-19")).toBe("oggi");
    expect(dueLabel("2026-12-19", "2026-12-20")).toBe("domani");
    expect(dueLabel("2026-12-19", "2026-12-28")).toBe("tra 9 giorni");
    expect(dueLabel("2026-12-19", "2026-12-18")).toBe("scaduta da 1 giorno");
    expect(dueLabel("2026-12-19", "2026-12-16")).toBe("scaduta da 3 giorni");
  });
});

describe("anello", () => {
  it("quota fra 0 e 1", () => {
    expect(ringRatio(7.5, 10)).toBe(0.75);
    expect(ringRatio(12, 10)).toBe(1);
    expect(ringRatio(-1, 10)).toBe(0);
    expect(ringRatio(3, 0)).toBe(0);
    expect(ringRatio(NaN, 10)).toBe(0);
  });
});
