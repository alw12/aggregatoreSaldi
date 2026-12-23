/**
 * Un file scaricato dal sito della banca → righe di celle: CSV (qualunque separatore e codifica), Excel .xlsx
 * e i ".xls" che in realtà sono tabelle HTML. Nessuna formula o macro viene eseguita: si leggono solo i valori.
 */
import { inflateRawSync } from "node:zlib";

export const MAX_FILE = 4_000_000;
const MAX_ROWS = 20_000;
const MAX_COLS = 60;
const MAX_XML = 40_000_000;

const entity = (s: string) =>
  s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (all, e: string) => {
    const named: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", euro: "€", agrave: "à", egrave: "è", eacute: "é", igrave: "ì", ograve: "ò", ugrave: "ù" };
    if (e[0] !== "#") return named[e.toLowerCase()] ?? all;
    const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "";
  });

export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

export function parseCsv(text: string): string[][] {
  const head = text.slice(0, 20_000).replace(/"[^"]*"/g, "");
  const count = (c: string) => head.split(c).length;
  const sep = [";", "\t", "|", ","].reduce((a, b) => (count(b) > count(a) ? b : a));
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  const endCell = () => {
    if (row.length < MAX_COLS) row.push(cell.trim());
    cell = "";
  };
  const endRow = () => {
    endCell();
    if (row.some(Boolean)) rows.push(row);
    row = [];
  };
  for (let i = 0; i < text.length && rows.length < MAX_ROWS; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') cell += text[++i];
      else quoted = false;
    } else if (c === '"' && !cell.trim()) {
      quoted = true;
      cell = "";
    } else if (c === sep) endCell();
    else if (c === "\n") endRow();
    else if (c !== "\r") cell += c;
  }
  if (cell || row.length) endRow();
  return rows;
}

function parseHtml(text: string): string[][] {
  return [...text.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)]
    .slice(0, MAX_ROWS)
    .map((r) => [...r[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].slice(0, MAX_COLS).map((c) => entity(c[1].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim()))
    .filter((r) => r.some(Boolean));
}

/** I file dentro uno zip che servono, decompressi (con un tetto alla dimensione, contro gli archivi-bomba). */
function unzip(b: Buffer, want: (name: string) => boolean): Map<string, string> {
  const out = new Map<string, string>();
  let eocd = b.length - 22;
  while (eocd >= 0 && b.readUInt32LE(eocd) !== 0x06054b50) eocd--;
  if (eocd < 0) throw new Error("zip");
  let at = b.readUInt32LE(eocd + 16);
  let budget = MAX_XML;
  for (let i = 0, n = b.readUInt16LE(eocd + 10); i < n; i++) {
    if (b.readUInt32LE(at) !== 0x02014b50) throw new Error("zip");
    const method = b.readUInt16LE(at + 10), size = b.readUInt32LE(at + 20), nameLen = b.readUInt16LE(at + 28);
    const local = b.readUInt32LE(at + 42);
    const name = b.toString("utf8", at + 46, at + 46 + nameLen);
    if (want(name)) {
      const start = local + 30 + b.readUInt16LE(local + 26) + b.readUInt16LE(local + 28);
      const raw = b.subarray(start, start + size);
      const data = method === 0 ? raw : inflateRawSync(raw, { maxOutputLength: budget });
      budget -= data.length;
      if (budget <= 0) throw new Error("zip");
      out.set(name, data.toString("utf8"));
    }
    at += 46 + nameLen + b.readUInt16LE(at + 30) + b.readUInt16LE(at + 32);
  }
  return out;
}

const textOf = (xml: string) => entity([...xml.matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g)].map((m) => m[1]).join(""));

function parseXlsx(bytes: Uint8Array): string[][] {
  const files = unzip(Buffer.from(bytes), (n) => n === "xl/sharedStrings.xml" || /^xl\/worksheets\/sheet\d+\.xml$/.test(n));
  const first = [...files.keys()].filter((n) => n.includes("worksheets")).sort((a, b) => a.length - b.length || a.localeCompare(b))[0];
  if (!first) throw new Error("xlsx");
  const shared = [...(files.get("xl/sharedStrings.xml") ?? "").matchAll(/<(?:\w+:)?si\b[^>]*>([\s\S]*?)<\/(?:\w+:)?si>/g)].map((m) => textOf(m[1]));
  const rows: string[][] = [];
  for (const r of files.get(first)!.matchAll(/<(?:\w+:)?row\b[^>]*>([\s\S]*?)<\/(?:\w+:)?row>/g)) {
    const row: string[] = [];
    for (const c of r[1].matchAll(/<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
      const ref = c[1].match(/\br="([A-Z]+)\d+"/)?.[1];
      const col = ref ? [...ref].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1 : row.length;
      if (col >= MAX_COLS) continue;
      const type = c[1].match(/\bt="(\w+)"/)?.[1];
      const v = c[2]?.match(/<(?:\w+:)?v\b[^>]*>([\s\S]*?)<\/(?:\w+:)?v>/)?.[1] ?? "";
      let value = type === "s" ? (shared[Number(v)] ?? "") : type === "inlineStr" ? textOf(c[2] ?? "") : entity(v);
      // I numeri di Excel hanno il punto decimale e a volte code tipo 12.300000000001: si riscrivono all'italiana
      if ((!type || type === "n") && v && Number.isFinite(Number(v))) value = String(Math.round(Number(v) * 100) / 100).replace(".", ",");
      while (row.length < col) row.push("");
      row[col] = value.trim();
    }
    if (row.some(Boolean)) rows.push(row);
    if (rows.length >= MAX_ROWS) break;
  }
  return rows;
}

/** Lancia un errore leggibile se il file non è una tabella. */
export function parseTable(bytes: Uint8Array): string[][] {
  if (!bytes.length) throw new Error("Il file è vuoto");
  if (bytes.length > MAX_FILE) throw new Error("Il file supera i 4 MB: scarica un periodo più corto");
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    try {
      return parseXlsx(bytes);
    } catch {
      throw new Error("Non riesco a leggere questo file Excel: aprilo e salvalo come CSV");
    }
  }
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new Error("È un vecchio formato .xls: aprilo e salvalo come .xlsx o CSV");
  if (bytes[0] === 0x25 && bytes[1] === 0x50) throw new Error("È un PDF: dal sito della banca scarica i movimenti in CSV o Excel");
  const text = decodeText(bytes).replace(/^\uFEFF/, "");
  return /<table\b/i.test(text) ? parseHtml(text) : parseCsv(text);
}
