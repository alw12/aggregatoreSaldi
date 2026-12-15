import { deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { pdfTextItems, type TextItem } from "@/lib/pdf-text";
import { employerPension, extraOfId, itNumber, parsePayslip, PAYSLIP_ID_RE, payslipId, pensionInflow, regularSlips, sortSlips } from "@/lib/payslip";
import { pensionMix } from "@/lib/pension-mix";
import { pensionDeduction } from "@/lib/pension-tax";
import { mealVoucherSummary } from "@/lib/meal-vouchers";

/** Un PDF minimo con un flusso di testo compresso, come quelli dei programmi paghe. */
function tinyPdf(lines: [number, number, string][]): Uint8Array {
  const content = lines.map(([x, y, t]) => `BT\n/F1 8 Tf\n1 0 0 1 ${x} ${y} Tm\n(${t.replace(/[()\\]/g, (c) => `\\${c}`)})Tj\nET`).join("\n");
  const z = deflateSync(Buffer.from(content, "latin1"));
  return Buffer.concat([
    Buffer.from(`%PDF-1.4\n1 0 obj\n<< /Length ${z.length} /Filter /FlateDecode >>\nstream\n`, "latin1"),
    z,
    Buffer.from("\nendstream\nendobj\n%%EOF\n", "latin1"),
  ]);
}

describe("testo dei PDF", () => {
  it("legge testo e posizioni da un flusso compresso", () => {
    const items = pdfTextItems(tinyPdf([[22, 700, "Rossi (Mario)"], [335, 561.9, "Marzo  2027"]]));
    expect(items).toEqual([
      { x: 22, y: 700, text: "Rossi (Mario)" },
      { x: 335, y: 561.9, text: "Marzo  2027" },
    ]);
  });
  it("rifiuta un file che non è un PDF", () => {
    expect(() => pdfTextItems(new TextEncoder().encode("ciao"))).toThrow("non è un PDF");
  });
});

describe("importi", () => {
  it("formato italiano", () => {
    expect(itNumber("2.381,55")).toBe(2381.55);
    expect(itNumber("-4,45")).toBe(-4.45);
    expect(itNumber("85,05500")).toBe(85.055);
    expect(itNumber("c/DIP")).toBeNull();
    expect(itNumber("2026")).toBe(2026);
  });
});

/** Un cedolino inventato con la griglia del Libro Unico del Lavoro. */
const it_ = (y: number, x: number, text: string): TextItem => ({ x, y, text });
const slip: TextItem[] = [
  it_(743.8, 22.2, "ESEMPIO SPA"),
  it_(705.9, 277.7, "01/02/1990"),
  it_(705.9, 333.1, "RSSMRA90B01H501X"),
  it_(561.9, 335, "Marzo  2027"),
  it_(514.8, 21.3, "AA245"), it_(514.8, 58.2, "Retribuzione"), it_(514.9, 253.3, "26,00"), it_(514.8, 310.4, "100,00000"), it_(514.9, 536.4, "2.600,00"),
  it_(475.7, 21.3, "TN0171"), it_(475.7, 58.2, "Buono Pasto Esente*"), it_(475.7, 314.8, "8,00000"), it_(475.7, 399.4, "160,00"),
  it_(465.9, 21.3, "W80065"), it_(465.9, 58.2, "TFR a FONDO PENSIONE"), it_(465.9, 305.9, "100,00000"), it_(465.9, 399.4, "180,00"),
  it_(446.3, 21.3, "005"), it_(446.3, 58.2, "INPS-FPLD/IVS"), it_(446.3, 196.4, "c/DIP"), it_(446.3, 312.6, "2.600,00"), it_(446.3, 403.9, "9,190"), it_(446.5, 475.6, "238,94"),
  it_(426.8, 21.3, "FFB"), it_(426.8, 58.2, "FONDO - PENS.dip"), it_(426.8, 196.4, "c/DIP"), it_(426.8, 312.6, "2.600,00"), it_(426.8, 403.9, "1,500"), it_(426.9, 480, "39,00"),
  it_(417.2, 313.3, "CTB. DED."),
  it_(407.2, 21.3, "F00065"), it_(407.2, 58.2, "FONDO PENSIONE"), it_(407.2, 323.7, "91,00"),
  it_(368.1, 21.3, "001"), it_(368.1, 58.2, "Addizionale regionale"), it_(368.1, 255.4, "2026"), it_(368.1, 323.7, "30,00"), it_(368.2, 480, "30,00"),
  it_(243, 295.2, "2.322,06"), it_(243, 402.4, "534,07"),
  it_(218.5, 475.3, "622,94"), it_(218.5, 538.9, "2.600,00"),
  it_(202.6, 234, "Data valuta: 27-03-2027"),
  it_(169.9, 52.3, "3.000,00"), it_(169.9, 192.6, "540,00"), it_(169.2, 267.5, "540,00"),
  it_(167.3, 493.7, "1.977,06"),
  it_(144.7, 544.1, "315,00"),
  it_(121.3, 231.3, "6.966,18"),
  it_(77.9, 31.4, "FERIE"), it_(77.9, 138.4, "40,00"), it_(77.9, 447, "120,50"),
  it_(68.2, 31.4, "R.O.L."), it_(68.2, 447, "16,00"),
];

describe("cedolino", () => {
  const p = parsePayslip(slip, new Date("2027-04-01T00:00:00Z"));
  it("riquadri fissi", () => {
    expect(p).toMatchObject({
      month: "2027-03", payDate: "2027-03-27", employer: "ESEMPIO SPA", birthDate: "1990-02-01",
      gross: 2600, deductions: 622.94, net: 1977.06, taxable: 2322.06, irpef: 315, taxableYear: 6966.18,
      tfrPriorYears: 3000, tfrYear: 540, tfrFundYear: 540, leaveHours: 120.5, rolHours: 16,
    });
  });
  it("voci: INPS, addizionali, buoni pasto, fondo pensione e TFR", () => {
    expect(p).toMatchObject({
      inps: 238.94, surcharges: 30, mealVouchers: 160, mealVoucherCount: 20, mealVoucherValue: 8,
      pensionEmployee: 39, pensionDeductible: 91, pensionFund: "FONDO PENSIONE", tfrMonth: 180, tfrToFund: true,
    });
    expect(employerPension(p)).toBe(52);
    expect(pensionInflow(p)).toBe(271);
  });
  it("TFR al fondo di Tesoreria: non va al fondo pensione", () => {
    const q = parsePayslip(slip.map((i) => (i.text === "TFR a FONDO PENSIONE" ? { ...i, text: "Vers.TFR a F.Tesor. corr." } : i)));
    expect(q).toMatchObject({ tfrMonth: 180, tfrToFund: false });
    expect(pensionInflow(q)).toBe(91);
  });
  it("buoni pasto in due righe (esente e tassata): stessi buoni, valore sommato", () => {
    const q = parsePayslip([...slip, it_(456, 21.3, "TN0172"), it_(456, 58.2, "Buono Pasto Imponibile"), it_(456, 253.3, "20,00"), it_(456, 314.8, "2,00000"), it_(456, 399.4, "40,00")]);
    expect(q).toMatchObject({ mealVouchers: 200, mealVoucherCount: 20, mealVoucherValue: 10 });
  });
  it("formato sconosciuto: errore chiaro", () => {
    expect(() => parsePayslip([it_(500, 10, "Fattura n. 12")])).toThrow("mese del cedolino");
  });
});

/** La tredicesima dello stesso formato: "Tredicesima" accanto al periodo, intestazione completa del Libro Unico. */
const thirteenth: TextItem[] = [
  it_(755.4, 21.3, "LIBRO UNICO DEL LAVORO"),
  it_(743.8, 22.2, "ESEMPIO SPA"),
  it_(731.9, 22, "Via Roma"),
  it_(721, 22.2, "00100"), it_(721, 60.4, "ROMA"),
  it_(728.9, 275.3, "Data Ass. Conv."), it_(728.9, 336.8, "Data Assunzione"),
  it_(721.9, 277.7, "01/01/2015"), it_(721.9, 341, "01/03/2020"),
  it_(705.9, 277.7, "01/02/1990"),
  it_(561.9, 336.7, "Dicembre  2026"), it_(561.9, 449.4, "Tredicesima"),
  it_(514.8, 21.3, "R4100"), it_(514.8, 58.2, "Tredicesima"), it_(514.9, 253.3, "12,00"), it_(514.8, 310.4, "200,00000"), it_(514.9, 536.4, "2.400,00"),
  it_(446.3, 21.3, "005"), it_(446.3, 58.2, "INPS-FPLD/IVS"), it_(446.3, 196.4, "c/DIP"), it_(446.3, 312.6, "2.400,00"), it_(446.3, 403.9, "9,190"), it_(446.5, 475.6, "220,56"),
  it_(407.2, 21.3, "F00065"), it_(407.2, 58.2, "FONDO PENSIONE"), it_(407.2, 323.7, "84,00"),
  it_(243, 295.2, "2.179,44"),
  it_(218.5, 475.3, "700,00"), it_(218.5, 538.9, "2.400,00"),
  it_(202.6, 234, "Data valuta: 15-12-2026"),
  it_(167.3, 493.7, "1.700,00"),
  it_(144.7, 544.1, "479,44"),
  it_(121.3, 231.3, "30.000,00"),
];

describe("tredicesima e quattordicesima", () => {
  const p = parsePayslip(thirteenth, new Date("2026-12-20T00:00:00Z"));
  it("riconosciuta dal periodo, con i suoi numeri", () => {
    expect(p).toMatchObject({ month: "2026-12", extra: "tredicesima", payDate: "2026-12-15", gross: 2400, net: 1700, irpef: 479.44, inps: 220.56, pensionDeductible: 84 });
    expect(payslipId(p)).toBe("2026-12-13");
  });
  it("azienda sotto il titolo del Libro Unico, sede dal CAP, data di assunzione", () => {
    expect(p).toMatchObject({ employer: "ESEMPIO SPA", employerCity: "ROMA", hiredAt: "2020-03-01", birthDate: "1990-02-01" });
  });
  it("il cedolino normale resta del mese", () => {
    expect(parsePayslip(slip).extra).toBeNull();
    expect(payslipId(parsePayslip(slip))).toBe("2027-03");
  });
  it("quattordicesima e altre scritte", () => {
    const q = parsePayslip(thirteenth.map((i) => (i.text === "Tredicesima" && i.x > 400 ? { ...i, text: "Quattordicesima" } : i)));
    expect(payslipId(q)).toBe("2026-12-14");
    const r = parsePayslip(thirteenth.map((i) => (i.text === "Tredicesima" && i.x > 400 ? { ...i, text: "13ma mensilità" } : i)));
    expect(r.extra).toBe("tredicesima");
  });
  it("chiavi", () => {
    for (const id of ["2026-12", "2026-12-13", "2026-06-14"]) expect(PAYSLIP_ID_RE.test(id)).toBe(true);
    for (const id of ["2026-13", "2026-12-12", "2026-12-1"]) expect(PAYSLIP_ID_RE.test(id)).toBe(false);
    expect([extraOfId("2026-12-13"), extraOfId("2026-06-14"), extraOfId("2026-12")]).toEqual(["tredicesima", "quattordicesima", null]);
  });

  // Dicembre: cedolino normale (con il fondo e i buoni) accreditato il 27, tredicesima il 15
  const dec = { ...parsePayslip(slip), month: "2026-12", payDate: "2026-12-27", taxable: 2300, taxableYear: 32_000 };
  const nov = { ...parsePayslip(slip), month: "2026-11", payDate: "2026-11-27", taxable: 2300, taxableYear: 27_500 };
  const all = sortSlips([dec, p, nov]);
  it("in ordine di tempo, e fuori dai conti del mese", () => {
    expect(all.map(payslipId)).toEqual(["2026-11", "2026-12-13", "2026-12"]);
    expect(regularSlips(all).map(payslipId)).toEqual(["2026-11", "2026-12"]);
    // Versamenti al fondo del mese: quelli del cedolino normale, anche se la tredicesima fosse l'ultima
    expect(pensionMix([nov, dec, p])?.month).toBe("2026-12");
    expect(pensionMix([nov, dec, p])?.total).toBe(pensionInflow(dec));
    // Buoni pasto: la tredicesima non è un mese senza buoni
    expect(mealVoucherSummary(all)?.months.map((m) => m.month)).toEqual(["2026-11", "2026-12"]);
  });
  it("deduzione del fondo: conta anche la tredicesima, e l'imponibile annuo non la stima due volte", () => {
    const d = pensionDeduction(all, "2026")!;
    expect(d.months).toBe(2);
    expect(d.deducted).toBe(91 + 91 + 84);
    // 32.000 progressivo − 2.179,44 di tredicesima, su 12 mesi, più la tredicesima vera
    expect(d.taxableYear).toBe(32_000);
  });
});
