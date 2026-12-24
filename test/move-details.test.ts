import { describe, expect, it } from "vitest";
import { channelOf, moveDetails, placeFromText, whenFromText } from "@/lib/move-details";
import type { Movement } from "@/lib/flows";

const mv = (over: Partial<Movement>): Movement => ({
  id: "a:1",
  date: "2026-12-01",
  amount: -39.7,
  currency: "EUR",
  party: "Bar Centrale",
  account: "Banca, Conto",
  kind: "out",
  ...over,
});

describe("data e ora dalla causale", () => {
  it("formati delle banche italiane", () => {
    expect(whenFromText("PAGAMENTO POS BAR X 28/11/2026 21.04 VINCI Op.1")).toEqual({ date: "2026-11-28", time: "21:04" });
    expect(whenFromText("acquisto del 03.11.26 ore 9:05 presso Y")).toEqual({ date: "2026-11-03", time: "09:05" });
    expect(whenFromText("2026-11-28T21:04:00 Bar")).toEqual({ date: "2026-11-28", time: "21:04" });
    expect(whenFromText("Rata 12.50 euro")).toEqual({ date: null, time: null });
    expect(whenFromText("01/12/2026 25.99")).toEqual({ date: "2026-12-01", time: null });
  });
});

describe("luogo dalla causale", () => {
  it("la località dopo data e ora", () => {
    expect(placeFromText("PAGAMENTO POS BAR X 21/11/2026 10.49 CALENZANO Op.683101 carta ****1234")).toBe("Calenzano");
    expect(placeFromText("PAGAMENTO POS BAR X 21/11/2026 10.49 SAN MINIATO BASSO Op.1")).toBe("San Miniato Basso");
    expect(placeFromText("PRELIEVO ATM 14/11/2026 14.03 CARTA ****1234")).toBeNull();
    expect(placeFromText("Unicoop Empoli")).toBeNull();
  });
});

describe("online o di persona", () => {
  it("dalla descrizione e dal codice esercente", () => {
    expect(channelOf("PAGAMENTO POS BAR X 28/11/2026 21.04 VINCI").channel).toBe("store");
    expect(channelOf("PAGAMENTO POS AMAZON.IT 28/11/2026 10.00 AMAZON.IT").channel).toBe("online");
    expect(channelOf("Www.amazon.* 8p3v35sp5")).toMatchObject({ channel: "online", why: expect.stringMatching(/www\./i) });
    expect(channelOf("Negozio", "5968").channel).toBe("online");
    expect(channelOf("Supermercato", "5411").channel).toBe("card");
    expect(channelOf("PRELIEVO UP EMPOLI 1 ATM 768 14/11/2026 14.03").channel).toBe("atm");
    expect(channelOf("DOMICILIAZIONE (ADDEBITO DIRETTO SEPA) FORNITORE CID.IT00").channel).toBe("debit");
    expect(channelOf("COMMISSIONI BONIFICO A Mario TRN EA26").channel).toBe("transfer");
    expect(channelOf("Rata Finanziamento Banca S.p.a.").channel).toBe("unknown");
    expect(channelOf("Finanziaria Esempio S.p.a. CID.IT000020000000000000002").channel).toBe("debit");
  });
});

describe("scheda del movimento", () => {
  it("BancoPosta: tutto dalla causale", () => {
    const d = moveDetails(mv({ party: "PAGAMENTO POS BAR CENTRALE 28/11/2026 21.04 VINCI Op.689124 carta ****1234" }));
    expect(d).toMatchObject({
      merchant: "Bar Centrale",
      date: "2026-11-28",
      time: "21:04",
      booked: "2026-12-01",
      place: "Vinci",
      channel: "store",
      card: "1234",
      mapQuery: "Bar Centrale, Vinci",
    });
  });
  it("campi strutturati: indirizzo, paese, codice esercente, valuta estera", () => {
    const d = moveDetails(
      mv({
        party: "Cafe Bleu",
        info: { town: "PARIS", country: "FR", address: "Rue X 3, 75001", mcc: "5812", opDate: "2026-11-29", booked: "2026-11-30", original: { amount: 12, currency: "USD", rate: 0.92 } },
      }),
    );
    expect(d).toMatchObject({ date: "2026-11-29", booked: "2026-11-30", place: "Paris, Francia", address: "Rue X 3, 75001", channel: "card", mcc: "ristorante (5812)" });
    expect(d.original).toMatch(/12,00.*USD|USD.*12,00/);
    expect(d.time).toBeNull();
  });
  it("senza dettagli dalla banca: niente luogo inventato né mappa", () => {
    const d = moveDetails(mv({ party: "Unicoop Empoli" }));
    expect(d).toMatchObject({ place: null, time: null, channel: "unknown", mapQuery: null, booked: null });
  });
});
