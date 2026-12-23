import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { parseTable } from "@/lib/table-file";
import { newOnly, parseAmount, parseDate, readStatement, toImported } from "@/lib/import-moves";

const enc = (s: string) => new TextEncoder().encode(s);
const read = (s: string) => readStatement(parseTable(enc(s)));

/** Uno zip minimo, come quello di Excel. */
function zip(files: Record<string, string>): Uint8Array {
  const parts: Buffer[] = [], dir: Buffer[] = [];
  let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = deflateRawSync(Buffer.from(text)), n = Buffer.from(name);
    const l = Buffer.alloc(30);
    l.writeUInt32LE(0x04034b50, 0); l.writeUInt16LE(8, 8); l.writeUInt32LE(data.length, 18); l.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(8, 10); c.writeUInt32LE(data.length, 20); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42);
    parts.push(l, n, data); dir.push(c, n);
    at += 30 + n.length + data.length;
  }
  const d = Buffer.concat(dir), e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(Object.keys(files).length, 10); e.writeUInt32LE(d.length, 12); e.writeUInt32LE(at, 16);
  return new Uint8Array(Buffer.concat([...parts, d, e]));
}

describe("file della banca", () => {
  it("CSV italiano con righe sopra i titoli, dare e avere, a capo tra virgolette", () => {
    const s = read('Conto;IT00\r\n\r\nData contabile;Data valuta;Addebiti (euro);Accrediti (euro);Descrizione operazioni\r\n03/02/2024;01/02/2024;1.234,56;;"PAGAMENTO POS\nBAR ""ROMA"""\r\n05/02/2024;05/02/2024;;1.800,00;STIPENDIO\r\n;;;;Saldo\r\n');
    expect(s.rows).toEqual([
      { date: "2024-02-03", amount: -1234.56, currency: "EUR", party: 'PAGAMENTO POS BAR "ROMA"', text: 'PAGAMENTO POS BAR "ROMA"' },
      { date: "2024-02-05", amount: 1800, currency: "EUR", party: "STIPENDIO", text: "STIPENDIO" },
    ]);
    expect(s.skipped).toBe(1);
  });
  it("CSV di Revolut: virgole, commissione tolta, annullati saltati", () => {
    const s = read("Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance\nCARD_PAYMENT,Current,2024-01-02 10:00:00,2024-01-03 11:00:00,Trenitalia,-20.50,0.50,EUR,COMPLETED,10\nCARD_PAYMENT,Current,2024-01-02 10:00:00,,Uber,-9.00,0.00,EUR,REVERTED,10\n");
    expect(s.rows).toMatchObject([{ date: "2024-01-03", amount: -21, party: "Trenitalia" }]);
    expect(s.skipped).toBe(1);
  });
  it("Excel: testi condivisi, date come numeri, celle vuote", () => {
    const cell = (r: string, v: string, t = "") => `<c r="${r}"${t && ` t="${t}"`}><v>${v}</v></c>`;
    const s = readStatement(parseTable(zip({
      "xl/sharedStrings.xml": "<sst><si><t>Data</t></si><si><t>Concetto</t></si><si><t>Importo</t></si><si><r><t>Bar </t></r><r><t>&amp; Caff&#232;</t></r></si></sst>",
      "xl/worksheets/sheet1.xml": `<worksheet><sheetData><row r="1">${cell("A1", "0", "s")}${cell("B1", "1", "s")}${cell("D1", "2", "s")}</row><row r="2">${cell("A2", "45292")}${cell("B2", "3", "s")}<c r="C2"/>${cell("D2", "-12.300000000000001")}</row></sheetData></worksheet>`,
    })));
    expect(s.rows).toMatchObject([{ date: "2024-01-01", amount: -12.3, party: "Bar & Caffè" }]);
  });
  it("tabella HTML salvata come .xls e testo Windows-1252", () => {
    expect(read("<html><table><tr><th>Data</th><th>Importo</th><th>Causale</th></tr><tr><td>1/3/24</td><td>-5,00 &euro;</td><td>Caff&egrave;</td></tr></table>").rows).toMatchObject([{ date: "2024-03-01", amount: -5, party: "Caffè" }]);
    expect(readStatement(parseTable(new Uint8Array([...enc("Data;Importo;Causale\n01/03/2024;-5;Caff"), 0xe8]))).rows[0].party).toBe("Caffè");
  });
  it("rifiuta con un messaggio chiaro quello che non è un elenco di movimenti", () => {
    expect(() => read("ciao;mondo\n1;2")).toThrow("titoli delle colonne");
    expect(() => parseTable(new Uint8Array([0xd0, 0xcf, 1]))).toThrow(".xls");
    expect(() => parseTable(enc("%PDF-1.4"))).toThrow("PDF");
    expect(() => parseTable(new Uint8Array([0x50, 0x4b, 3, 4]))).toThrow("Excel");
  });
  it("importi e date in tutti i formati", () => {
    expect(["1.234,56", "1,234.56", "-12", "12,50-", "(3,20)", "− 5,00 €", "2.064", "0.5", "abc", ""].map(parseAmount)).toEqual([1234.56, 1234.56, -12, -12.5, -3.2, -5, 2064, 0.5, null, null]);
    expect(["31/12/2023", "2023-12-31T10:00", "31.12.23", "3 gen 2024", "31/02/2024", "boh"].map((x) => parseDate(x))).toEqual(["2023-12-31", "2023-12-31", "2023-12-31", "2024-01-03", null, null]);
    expect(read("Date,Amount,Description\n01/02/2024,-1,a\n01/25/2024,-2,b").rows.map((r) => r.date)).toEqual(["2024-01-02", "2024-01-25"]);
  });
});

describe("senza doppioni", () => {
  const row = (date: string, amount = -1.2, party = "Bar") => ({ date, amount, currency: "EUR", party, text: party });
  it("stesso file due volte: stessi id; due caffè uguali restano due", () => {
    const a = toImported([row("2024-01-01"), row("2024-01-01")], "BBVA");
    expect(new Set(a.map((x) => x.id)).size).toBe(2);
    expect(newOnly([], [...a, ...toImported([row("2024-01-01"), row("2024-01-01"), row("2024-01-02")], "BBVA")])).toHaveLength(3);
  });
  it("dove ci sono già i movimenti della banca vale la banca, anche al confine", () => {
    const bank = [{ date: "2024-03-10", amount: -1.2 }, { date: "2024-03-20", amount: -9 }];
    const x = toImported([row("2024-03-08"), row("2024-03-07"), row("2024-03-15", -7), row("2024-01-01", -4)], "BBVA");
    expect(newOnly(bank, x).map((m) => m.date)).toEqual(["2024-03-07", "2024-01-01"]);
  });
  it("accanto a quelli scritti a mano toglie solo gli uguali", () => {
    expect(newOnly([{ date: "2024-03-10", amount: -1.2, manual: true }], toImported([row("2024-03-10"), row("2024-05-01")], "Contanti")).map((m) => m.date)).toEqual(["2024-05-01"]);
  });
});
