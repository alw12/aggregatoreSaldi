import { describe, expect, it } from "vitest";
import { categorize, spendingByCategory, learnHome } from "@/lib/categories";
import type { Movement } from "@/lib/flows";

const mv = (date: string, amount: number, party: string, kind: Movement["kind"] = amount < 0 ? "out" : "in"): Movement => ({
  id: `${date}${party}${amount}`, date, amount, currency: "EUR", party, account: "Banca, Conto", kind,
});

describe("categorie di spesa", () => {
  it("riconosce le controparti più comuni", () => {
    const c = (party: string) => categorize({ party, amount: -10, currency: "EUR" });
    expect(c("ESSELUNGA SPA MILANO")).toBe("spesa");
    expect(c("PAGAMENTO POS LIDL 1234")).toBe("spesa");
    expect(c("Deliveroo Italy")).toBe("ristoranti");
    expect(c("BAR CENTRALE")).toBe("ristoranti");
    expect(c("ENI STATION 123")).toBe("trasporti");
    expect(c("New Gas Network Di Mando")).toBe("trasporti");
    expect(c("Unicoop Firenze Empoli")).toBe("spesa");
    expect(c("CANONE CONTO Relativo a Agosto 2026")).toBe("banca");
    expect(c("COMMISSIONI BONIFICO A Mario Rossi")).toBe("banca");
    expect(c("COMMISSIONI DOMICILIAZIONE (ADDEBITO DIRETTO SEPA) Mario Rossi")).toBe("banca");
    expect(c("Imposta di bollo e/c")).toBe("banca");
    expect(c("RATA FINANZIAMENTO FINANZIARIA ESEMPIO S.P.A.")).toBe("rate");
    expect(c("Metano Toscana - Empol")).toBe("trasporti");
    expect(c("PAGAMENTO POS TOSANO CALENZANO 12/09/2026")).toBe("spesa");
    expect(c("Crf Exp 3428")).toBe("spesa");
    expect(c("CAFE' VALENTINO")).toBe("ristoranti");
    expect(c("PAGAMENTO POS WWW.ALPSIM.IT 09/11/2026")).toBe("casa");
    expect(c("LEFTIES 17053")).toBe("shopping");
    // La causale di un bonifico basta per gli altri alla stessa persona
    const rent = [mv("2026-10-05", -300, "POSTAGIRO A neri deluca per Pag. Affitto"), mv("2026-11-05", -300, "POSTAGIRO A neri de luca TRN EA26000000000000PO per mese novembre"), mv("2026-11-06", -20, "POSTAGIRO A bianchi anna per cena")];
    expect(learnHome(rent).map((m) => categorize(m))).toEqual(["casa", "casa", "altro"]);
    expect(c("PAGAMENTO POS BIM Firenze Gigli 03/10/2026")).toBe("ristoranti");
    expect(c("Buoni & Belli Srl")).toBe("salute");
    expect(c("Ne. Group Srl")).toBe("spesa");
    expect(c("Top Laundry S.r.l.")).toBe("casa");
    expect(c("Crivide Di Lelli Cristin")).toBe("salute");
    expect(c("TIGOTA' 123")).toBe("salute");
    expect(c("D303 Altopascio")).toBe("ristoranti");
    expect(c("Eni Plenitude SDD")).toBe("casa");
    expect(c("ILIAD ITALIA")).toBe("casa");
    expect(c("AMAZON PRIME")).toBe("abbonamenti");
    expect(c("AMZN Mktp IT")).toBe("shopping");
    expect(c("FARMACIA COMUNALE")).toBe("salute");
    expect(c("Bonifico a Mario Rossi")).toBe("altro");
  });
  it("la rata di un prestito si riconosce dall'importo", () => {
    expect(categorize({ party: "SDD CORE 8812", amount: -219, currency: "EUR" }, { installments: [219] })).toBe("rate");
  });
  it("somma per categoria nel periodo, senza entrate, giroconti e soldi messi da parte; Altro in fondo", () => {
    const rows = spendingByCategory(
      [
        mv("2026-11-02", -50, "Esselunga"),
        mv("2026-11-03", -30, "Conad"),
        mv("2026-11-04", -219, "SDD 8812"),
        mv("2026-11-05", -500, "Bonifico Mario"),
        mv("2026-11-06", 1500, "Stipendio"),
        mv("2026-11-07", -200, "Revolut", "internal"),
        mv("2026-11-08", -300, "Scalable", "invest"),
        mv("2026-10-31", -99, "Esselunga"),
      ],
      "2026-11-01",
      "2026-11-31",
      { installments: [219] },
    );
    expect(rows.map((r) => [r.key, r.total])).toEqual([["rate", 219], ["spesa", 80], ["altro", 500]]);
  });
  it("le correzioni a mano vincono su regole e rate, per tutta la controparte", () => {
    const rules = { "mc donald": "spesa" as const, core: "casa" as const };
    expect(categorize({ party: "Mc Donald S 14", amount: -8, currency: "EUR" }, { rules })).toBe("spesa");
    expect(categorize({ party: "Mc Donald S 2", amount: -8, currency: "EUR" }, { rules })).toBe("spesa");
    expect(categorize({ party: "SDD CORE 8812", amount: -219, currency: "EUR" }, { installments: [219], rules })).toBe("casa");
    expect(categorize({ party: "Mc Donald S 14", amount: -8, currency: "EUR" })).toBe("ristoranti");
  });
});

describe("regole per nome e categorie personalizzate", () => {
  const m = (party: string, date = "2026-12-01", text?: string) => ({ party, amount: -10, currency: "EUR", date, ...(text ? { info: { text } } : {}) });

  it("jolly sul nome pulito, regex tra barre, descrizione", async () => {
    const { compilePattern, patternMatches } = await import("@/lib/categories");
    const rule = (pattern: string, field: "controparte" | "descrizione" = "controparte", since: string | null = null) => ({ pattern, field, since });
    expect(patternMatches(rule("Bim*"), m("PAGAMENTO POS BIM Firenze Gigli 03/10/2026 18.16 Campi Bisenzi Op.673177 carta *"))).toBe(true);
    expect(patternMatches(rule("Bim*"), m("Bim Firenze Gigli"))).toBe(true);
    expect(patternMatches(rule("Bim*"), m("Combimarket"))).toBe(false);
    expect(patternMatches(rule("Nespresso*"), m("NESPRESSO ITALIANA SPA"))).toBe(true);
    expect(patternMatches(rule("/caff[eè]/"), m("Bar Caffè Centrale"))).toBe(true);
    expect(patternMatches(rule("bim", "descrizione"), m("Pos", "2026-12-01", "acquisto bim capsule"))).toBe(true);
    // Con "since" vale solo dai movimenti di quel giorno in poi
    expect(patternMatches(rule("Bim*", "controparte", "2026-12-05"), m("Bim Firenze", "2026-12-01"))).toBe(false);
    expect(compilePattern("/[/")).toBeNull();
    expect(compilePattern("a.b(c)*")!.test("a.b(c)xyz")).toBe(true);
  });

  it("ordine: correzione della controparte, poi regole, poi rate e regole automatiche", async () => {
    const { categorize } = await import("@/lib/categories");
    const patterns = [{ id: "1", pattern: "Bim*", field: "controparte" as const, category: "spesa" as const, since: null, createdAt: "" }];
    expect(categorize(m("BIM Firenze Gigli"), { patterns })).toBe("spesa");
    expect(categorize(m("BIM Firenze Gigli"), { patterns, rules: { "bim firenze gigli": "shopping" } })).toBe("shopping");
    expect(categorize(m("BIM Firenze Gigli"))).toBe("ristoranti");
  });

  it("categorie personalizzate: registrate, riconosciute, tolte", async () => {
    const { CATEGORIES, categorize, customKey, isCategory, registerCategories, spendingByCategory } = await import("@/lib/categories");
    expect(customKey("Caffè & co.")).toBe("x_caffe_co");
    registerCategories({ x_caffe: { label: "Caffè", color: 3 } });
    expect(isCategory("x_caffe")).toBe(true);
    const patterns = [{ id: "1", pattern: "Nespresso*", field: "controparte" as const, category: "x_caffe" as const, since: null, createdAt: "" }];
    expect(categorize(m("Nespresso Boutique"), { patterns })).toBe("x_caffe");
    const rows = spendingByCategory([{ id: "a", kind: "out", account: "x", ...m("Nespresso Boutique") }], "2026-12-01", "2026-12-31", { patterns });
    expect(rows[0]).toMatchObject({ key: "x_caffe", label: "Caffè", total: 10 });
    registerCategories({});
    expect(isCategory("x_caffe")).toBe(false);
    expect(CATEGORIES.spesa.label).toBe("Spesa");
    // La regola verso una categoria tolta non vale più
    expect(categorize(m("Nespresso Boutique"), { patterns })).toBe("altro");
  });
});

describe("chi incassa l'affitto si impara dalla causale", () => {
  it("vale per lo stesso nome scritto in altri modi dalla banca, non per gli altri", () => {
    const moves = [
      mv("2026-12-07", -300, "POSTAGIRO A bianchini lucanna TRN EA26120000000000PO1600000000IT per Pag. Affitto"),
      mv("2026-12-07", -300, "BONIFICO SEPA ISTANTANEO TRN BPPIITRRXXX CCTX00000000000000 A bianchini lucanna P"),
      mv("2026-11-06", -400, "POSTAGIRO A bianchini luc anna TRN EA26000000000000PO1600000000IT per mese novembre"),
      mv("2026-10-09", -280, "POSTAGIRO A bianchini lucanna TRN EA26"),
      mv("2026-10-09", -28, "BONIFICO SEPA ISTANTANEO TRN CCTX00000000000000 A verdi paolo P"),
      mv("2026-10-10", -8, "Conad City"),
    ];
    expect(learnHome(moves).map((m) => categorize(m))).toEqual(["casa", "casa", "casa", "casa", "altro", "spesa"]);
  });
});
