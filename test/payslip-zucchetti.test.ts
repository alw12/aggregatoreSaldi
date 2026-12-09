import { deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { pdfTextItems, type TextItem } from "@/lib/pdf-text";
import { byEmployer, findCredit, parsePayslip, prettyName, type Payslip } from "@/lib/payslip";

/** Un PDF con albero delle pagine, un font CID (Identity-H) con ToUnicode e un modulo XObject. */
function cidPdf(): Uint8Array {
  // Codici = Unicode − 29, come nei font incorporati in sottoinsieme
  const enc = (t: string) => [...t].map((c) => (c.charCodeAt(0) - 29).toString(16).padStart(4, "0")).join("");
  const cmap = "/CIDInit /ProcSet findresource begin\nbegincmap\n1 begincodespacerange\n<0000><FFFF>\nendcodespacerange\n1 beginbfrange\n<0003><00ff><0020>\nendbfrange\n1 beginbfchar\n<0010><20AC>\nendbfchar\nendcmap\n";
  const page = `BT\n/F1 7 Tf\n1 0 0 1 431 729 Tm\n<${enc("Giugno 2026")}>Tj\nET\nBT\n/F1 7 Tf\n1 0 0 1 510 94 Tm\n[<${enc("2.705")}> -20 <${enc(",00")}>]TJ\nET\nq /Xf1 Do Q`;
  const form = "BT\n/T1 6 Tf\n1 0 0 1 5 5 Tm\n(ZUCCHETTI)Tj\nET";
  const objs: string[] = [];
  const add = (body: string) => objs.push(body);
  const stream = (dict: string, data: string) => {
    const z = deflateSync(Buffer.from(data, "latin1")).toString("latin1");
    return `<<${dict}/Filter/FlateDecode/Length ${z.length}>>stream\n${z}\nendstream`;
  };
  add("<</Type/Catalog/Pages 2 0 R>>"); // 1
  add("<</Type/Pages/Kids[3 0 R]/Count 1>>"); // 2
  add("<</Type/Page/Parent 2 0 R/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>/XObject<</Xf1 7 0 R>>>>>>"); // 3
  add(stream("", page)); // 4
  add("<</Type/Font/Subtype/Type0/BaseFont/X+DejaVu/Encoding/Identity-H/ToUnicode 6 0 R>>"); // 5
  add(stream("", cmap)); // 6
  add(stream("/Type/XObject/Subtype/Form/Resources<</Font<</T1 8 0 R>>>>", form)); // 7
  add("<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>"); // 8
  const body = objs.map((o, i) => `${i + 1} 0 obj\n${o}\nendobj\n`).join("");
  return Buffer.from(`%PDF-1.4\n${body}trailer<</Root 1 0 R>>\n%%EOF\n`, "latin1");
}

describe("PDF con font CID", () => {
  it("decodifica Identity-H con ToUnicode, TJ, moduli e numero di pagina", () => {
    const items = pdfTextItems(cidPdf());
    expect(items).toEqual(
      expect.arrayContaining([
        { x: 431, y: 729, text: "Giugno 2026", page: 1 },
        { x: 510, y: 94, text: "2.705,00", page: 1 },
        { x: 5, y: 5, text: "ZUCCHETTI", page: 1 },
      ]),
    );
  });
});

/** Un cedolino inventato con le posizioni del modello Zucchetti: pagina 1 cartellino, 2 voci, 3 totali. */
const z = (page: number, x: number, y: number, text: string): TextItem => ({ x, y, text, page });
const header = (p: number, period: string) => [
  z(p, 36, -4, "Modello per procedure della ZUCCHETTI di Lodi"),
  z(p, 85, 804, "ESEMPIO INDUSTRIE SPA"),
  z(p, 69, 772, "FIRENZE"),
  z(p, 237, 772, "(FI)"),
  z(p, 431, 729, period),
  z(p, 99, 695, "ROSSI MARIO"),
  z(p, 30, 669, "01-02-1990"),
  z(p, 77, 668, "15-09-2020"),
];
const zslip: TextItem[] = [
  z(1, 431, 729, "Febbraio"), z(1, 460, 729, "2027"), z(1, 60, 500, "8,00"),
  ...header(2, "Marzo 2027  1/28"),
  z(2, 39, 546, "Z00010"), z(2, 69, 546, "Anticipo Retribuzione"), z(2, 281, 546, "15,00000"), z(2, 364, 546, "160,00000"), z(2, 537, 546, "2.400,00"),
  z(2, 39, 536, "Z00015"), z(2, 69, 536, "Recupero Anticipo        MP"), z(2, 462, 536, "2.400,00"),
  z(2, 39, 515, "Z00020"), z(2, 69, 515, "Retribuzione Ordinaria   MP"), z(2, 281, 515, "15,00000"), z(2, 364, 515, "160,00000"), z(2, 537, 515, "2.400,00"),
  z(2, 39, 421, "Z00000"), z(2, 69, 421, "Contributo IVS"), z(2, 284, 421, "2.400,00"), z(2, 373, 421, "9,19000"), z(2, 469, 421, "220,56"),
  z(2, 39, 411, "Z00071"), z(2, 69, 411, "Contributo CIGS"), z(2, 284, 411, "2.400,00"), z(2, 373, 411, "0,30000"), z(2, 478, 411, "7,20"),
  z(2, 39, 380, "F02000"), z(2, 69, 380, "Imponibile IRPEF"), z(2, 284, 380, "2.172,24"),
  z(2, 39, 338, "F03020"), z(2, 69, 338, "Ritenute IRPEF"), z(2, 469, 338, "330,00"),
  z(2, 39, 307, "F09110"), z(2, 69, 307, "Addizionale regionale"), z(2, 402, 307, "100,00"), z(2, 473, 307, "20,00"),
  z(2, 39, 296, "F09130"), z(2, 69, 296, "Addizionale comunale"), z(2, 407, 296, "50,00"), z(2, 473, 296, "10,00"),
  ...header(3, "Marzo 2027  29/31"),
  z(3, 39, 484, "Z00346"), z(3, 69, 484, "Esonero IVS L. 197/2022"), z(3, 290, 484, "2.400,00"), z(3, 373, 484, "7,00000"), z(3, 544, 484, "168,00"),
  z(3, 69, 546, "Quota T.F.R."), z(3, 290, 546, "177,78"),
  z(3, 30, 121, "Ferie"), z(3, 122, 121, "10,00000"), z(3, 188, 121, "40,00000"), z(3, 252, 121, "8,00000"), z(3, 317, 121, "42,00000"),
  z(3, 30, 110, "Permessi"), z(3, 188, 111, "6,00000"), z(3, 317, 111, "6,00000"),
  z(3, 122, 132, "Residuo AP"), z(3, 188, 132, "Maturato"), z(3, 252, 132, "Goduto"), z(3, 317, 132, "Saldo"),
  z(3, 547, 136, "4.968,00"), z(3, 547, 124, "2.987,76"),
  z(3, 240, 187, "Imp. IRPEF"), z(3, 245, 174, "6.516,72"),
  z(3, 562, 112, "0,76"), z(3, 510, 94, "1.981,00"),
  z(3, 424, 76, "BANCA ESEMPIO SPA"), z(3, 424, 65, "FIRENZE"), z(3, 424, 56, "IBAN"), z(3, 446, 56, "IT60X0542811101000000123456"),
];

describe("cedolino Zucchetti", () => {
  const p = parsePayslip(zslip, new Date("2027-04-01T00:00:00Z"));
  it("periodo, azienda, date e banca", () => {
    expect(p).toMatchObject({
      month: "2027-03", payDate: null, employer: "ESEMPIO INDUSTRIE SPA", employerCity: "FIRENZE",
      birthDate: "1990-02-01", hiredAt: "2020-09-15", bank: "BANCA ESEMPIO SPA", iban: "IT60X0542811101000000123456",
    });
  });
  it("totali senza anticipo e recupero, esonero tolto dai contributi, voci su due pagine", () => {
    expect(p).toMatchObject({
      gross: 2568, deductions: 587.76, net: 1981, taxable: 2172.24, irpef: 330, inps: 59.76, surcharges: 30,
      tfrMonth: 177.78, tfrToFund: false, pensionEmployee: 0, taxableYear: 6516.72, leaveHours: 42, rolHours: 6,
    });
  });
  it("buoni pasto: valore e quantità dalle colonne, trattenuta dei buoni ignorata", () => {
    expect(p).toMatchObject({ mealVouchers: null, mealVoucherCount: null, mealVoucherValue: null });
    const q = parsePayslip([
      ...zslip,
      z(2, 39, 470, "Z50100"), z(2, 69, 470, "Buoni pasto elettronici"), z(2, 281, 470, "8,00000"), z(2, 364, 470, "18,00000"), z(2, 537, 470, "144,00"),
      z(2, 39, 460, "Z50110"), z(2, 69, 460, "Buoni pasto erogati"), z(2, 469, 460, "144,00"),
    ]);
    expect(q).toMatchObject({ mealVouchers: 144, mealVoucherCount: 18, mealVoucherValue: 8 });
  });
  it("senza periodo non è un cedolino", () => {
    expect(() => parsePayslip(zslip.filter((i) => !i.text.startsWith("Marzo 2027")))).toThrow("mese");
  });
});

describe("dove e quando", () => {
  const slip = (month: string, net: number, employer: string, extra: Partial<Payslip> = {}) => ({ month, net, employer, payDate: null, ...extra }) as Payslip;
  const mv = (date: string, amount: number, account = "Banca Uno, conto") => ({ date, amount, currency: "EUR", account, party: "x" });

  it("trova l'accredito del netto: stesso importo, vicino alla data attesa", () => {
    const moves = [mv("2027-03-10", 1813), mv("2027-04-12", 1813, "Banca, conto"), mv("2027-03-27", 1813.5), mv("2027-06-01", 1813)];
    expect(findCredit(slip("2027-03", 1813, "A"), moves)).toMatchObject({ date: "2027-04-12", account: "Banca, conto" });
    expect(findCredit(slip("2027-03", 1813, "A", { payDate: "2027-03-11" }), moves)).toMatchObject({ date: "2027-03-10" });
    expect(findCredit(slip("2027-03", 999, "A"), moves)).toBeNull();
  });

  it("raggruppa per azienda, dalla più recente", () => {
    const g = byEmployer([
      slip("2026-06", 2500, "ALFA COSTRUZIONI SPA", { employerCity: "PRATO", hiredAt: "2023-01-16" }),
      slip("2026-09", 1700, "BETA SERVIZI SRL"),
      slip("2026-11", 1900, "BETA SERVIZI SRL"),
      slip("2026-05", 1800, "Alfa Costruzioni S.p.A."),
    ]);
    expect(g.map((x) => [x.first, x.last, x.slips.length])).toEqual([["2026-09", "2026-11", 2], ["2026-05", "2026-06", 2]]);
    expect(g[1]).toMatchObject({ city: "PRATO", hiredAt: "2023-01-16", net: 4300 });
  });

  it("nomi in maiuscolo più leggibili", () => {
    expect(prettyName("ALFA COSTRUZIONI SPA")).toBe("Alfa Costruzioni SpA");
    expect(prettyName("BETA SISTEMI & SERVIZI SRL")).toBe("Beta Sistemi & Servizi Srl");
    expect(prettyName("Banca Esempio")).toBe("Banca Esempio");
  });
});
