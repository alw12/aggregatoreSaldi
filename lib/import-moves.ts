/**
 * Movimenti da un file della banca: riconosce le colonne dai titoli, legge date e importi all'italiana e
 * all'inglese, e li unisce a quelli già letti senza doppioni. Logica pura (testata in import-moves.test.ts).
 */
import { createHash } from "node:crypto";
import type { Movement } from "./flows";

export type Row = { date: string; amount: number; currency: string; party: string; text: string };
export type ImportedMove = Pick<Movement, "id" | "date" | "amount" | "currency" | "party"> & { text?: string };
export type Statement = { rows: Row[]; skipped: number; columns: { data: string; importo: string; descrizione: string } };

const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

// In ordine: vince il primo titolo che c'è. Prima la data contabile, la stessa che dà la banca via PSD2
const DATE_HEADS = [/^data (di )?(contab|registr)/, /contabil/, /^booking/, /^(completed|data di complet)/, /^(data|date|giorno)$/, /^data (dell )?(operaz|mov|transaz|esecuz)/, /^(operazione|transaction date|started)/, /^(data )?valuta$|value date/, /^(data|date)\b/];
const AMOUNT_HEADS = [/^(importo|amount|ammontare|importe)( in)?( eur| euro)?$/, /^(importo|amount|ammontare)\b(?!.*(origin|valuta))/, /^(movimento|valore) (eur|euro)/];
const IN_HEADS = /^(accredit|entrat|avere|credit|importo (a )?(credito|accredit)|money in)/;
const OUT_HEADS = /^(addebit|uscit|dare|debit|importo (a )?(debito|addebit)|money out)/;
const PARTY_HEADS = [/controparte|esercente|beneficiari|ordinante|payee|merchant/, /^nome/, /descrizione|description/, /^(concetto|operazione|movimento|dettagli|details)/, /causale/, /^(note|memo|tipo|type)/];
const TEXT_HEADS = /descri|causale|controparte|esercente|beneficiari|ordinante|dettagli|details|concetto|note|memo|payee|merchant|^nome|^operazione$|osservaz/;

const MONTHS = ["gen", "feb", "mar", "apr", "mag", "giu", "lug", "ago", "set", "ott", "nov", "dic"];

function iso(y: number, m: number, d: number): string | null {
  if (y < 100) y += 2000;
  const t = new Date(Date.UTC(y, m - 1, d));
  return y >= 1990 && y <= 2100 && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : null;
}

/** `us`: mese prima del giorno. I numeri come 45292 sono date di Excel. */
export function parseDate(raw: string, us = false): string | null {
  const s = raw.trim();
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})(?!\d)/);
  if (m) return us ? iso(+m[3], +m[1], +m[2]) : iso(+m[3], +m[2], +m[1]);
  m = s.match(/^(\d{1,2})[\s-]+([a-z]{3})[a-z]*\.?[\s-]+(\d{4}|\d{2})\b/i);
  if (m && MONTHS.includes(m[2].toLowerCase())) return iso(+m[3], MONTHS.indexOf(m[2].toLowerCase()) + 1, +m[1]);
  if (/^\d{5}(,\d+)?$/.test(s)) {
    const n = parseInt(s, 10);
    if (n > 32_000 && n < 74_000) return new Date(Date.UTC(1899, 11, 30) + n * 86_400_000).toISOString().slice(0, 10);
  }
  return null;
}

export function parseAmount(raw: string): number | null {
  let s = raw.replace(/[\s\u00a0'’]|€|eur(o)?/gi, "").replace(/[−–]/g, "-");
  if (!s) return null;
  let sign = 1;
  if (/^\(.*\)$/.test(s)) [s, sign] = [s.slice(1, -1), -1];
  if (/-$/.test(s)) [s, sign] = [s.slice(0, -1), -1];
  if (/^[+-]/.test(s)) [s, sign] = [s.slice(1), s[0] === "-" ? -sign : sign];
  const comma = s.lastIndexOf(","), dot = s.lastIndexOf(".");
  if (comma >= 0 && dot >= 0) s = comma > dot ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  else if (comma >= 0) s = s.indexOf(",") !== comma ? s.replace(/,/g, "") : s.replace(",", ".");
  else if (/^[1-9]\d{0,2}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
  return /^\d+(\.\d+)?$/.test(s) ? Math.round(sign * Number(s) * 100) / 100 : null;
}

export function readStatement(table: string[][]): Statement {
  let head = -1, date = -1, amount = -1, income = -1, outgo = -1;
  let titles: string[] = [];
  for (let i = 0; i < Math.min(60, table.length); i++) {
    titles = table[i].map(plain);
    const pick = (res: RegExp[]) => res.map((re) => titles.findIndex((t) => re.test(t))).find((n) => n >= 0) ?? -1;
    date = pick(DATE_HEADS);
    amount = pick(AMOUNT_HEADS);
    income = titles.findIndex((t) => IN_HEADS.test(t));
    outgo = titles.findIndex((t) => OUT_HEADS.test(t));
    if (income < 0 || outgo < 0) income = outgo = -1;
    if (date >= 0 && (amount >= 0 || income >= 0) && table[i].filter(Boolean).length >= 2) {
      head = i;
      break;
    }
  }
  if (head < 0) throw new Error("Non trovo i titoli delle colonne: servono almeno una data e un importo (oppure dare e avere)");
  // Con le due colonne separate il segno è sicuro: vincono sull'importo unico
  if (income >= 0) amount = -1;
  const party = PARTY_HEADS.map((re) => titles.findIndex((t, i) => re.test(t) && i !== date && i !== amount && i !== income && i !== outgo)).find((n) => n >= 0) ?? -1;
  const texts = titles.flatMap((t, i) => (TEXT_HEADS.test(t) && i !== date && i !== amount && i !== income && i !== outgo ? [i] : []));
  const currency = titles.findIndex((t) => /^(valuta|divisa|currency)$/.test(t) && titles.indexOf(t) !== date);
  const fee = titles.findIndex((t) => /^(fee|costo|commissione)$/.test(t));
  const state = titles.findIndex((t) => /^(stato|state|status)$/.test(t));
  const body = table.slice(head + 1);
  // mm/gg/aaaa solo se il file lo dimostra: qualche "giorno" oltre 12 al secondo posto e nessuno al primo
  const pairs = body.flatMap((r) => r[date]?.match(/^(\d{1,2})[-/.](\d{1,2})[-/.]\d/)?.slice(1, 3).map(Number) ? [r[date].match(/^(\d{1,2})[-/.](\d{1,2})/)!.slice(1, 3).map(Number)] : []);
  const us = pairs.some((p) => p[1] > 12) && !pairs.some((p) => p[0] > 12);

  const rows: Row[] = [];
  let skipped = 0;
  for (const r of body) {
    const d = parseDate(r[date] ?? "", us);
    let n: number | null;
    if (amount >= 0) n = parseAmount(r[amount] ?? "");
    else {
      const i = parseAmount(r[income] ?? ""), o = parseAmount(r[outgo] ?? "");
      n = i ? Math.abs(i) : o ? -Math.abs(o) : null;
    }
    const cost = fee >= 0 ? parseAmount(r[fee] ?? "") : null;
    if (n !== null && cost) n = Math.round((n - Math.abs(cost)) * 100) / 100;
    const done = state < 0 || !r[state] || /complet|contabil|esegu|booked|settled/i.test(r[state]);
    if (!d || !n || !done) {
      skipped++;
      continue;
    }
    const clean = (s: string) => s.replace(/\s+/g, " ").trim();
    const text = clean([...new Set(texts.map((i) => clean(r[i] ?? "")).filter(Boolean))].join(" ")).slice(0, 300);
    const code = currency >= 0 && /^[A-Z]{3}$/i.test(r[currency] ?? "") ? r[currency].toUpperCase() : "EUR";
    rows.push({ date: d, amount: n, currency: code, party: (clean(r[party] ?? "") || text || "Movimento").slice(0, 80), text });
  }
  const orig = table[head];
  return { rows, skipped, columns: { data: orig[date], importo: amount >= 0 ? orig[amount] : `${orig[outgo]} e ${orig[income]}`, descrizione: party >= 0 ? orig[party] : "nessuna" } };
}

/**
 * Id fatti del contenuto: ricaricando lo stesso file, o uno che si sovrappone, i movimenti sono gli stessi.
 * Due caffè identici nello stesso giorno restano due, grazie al numero d'ordine.
 */
export function toImported(rows: Row[], account: string): ImportedMove[] {
  const seen = new Map<string, number>();
  return rows.map((r) => {
    const base = [account, r.date, r.amount.toFixed(2), r.currency, r.party, r.text].join("|");
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return { id: `imp:${createHash("sha256").update(base).digest("hex").slice(0, 20)}:${n}`, date: r.date, amount: r.amount, currency: r.currency, party: r.party, ...(r.text && r.text !== r.party ? { text: r.text } : {}) };
  });
}

const days = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;

/**
 * Quali importati aggiungere a quelli che ci sono già sullo stesso conto. Da quando ci sono i movimenti della
 * banca valgono quelli; al confine, dove le date possono spostarsi di qualche giorno, si toglie chi ha lo
 * stesso importo. Accanto ai movimenti scritti a mano (`manual`) si toglie solo chi è uguale.
 */
export function newOnly(existing: Pick<Movement, "date" | "amount" | "manual">[], imported: ImportedMove[]): ImportedMove[] {
  const bank = existing.filter((m) => !m.manual);
  const start = bank.reduce<string | null>((a, m) => (!a || m.date < a ? m.date : a), null);
  const near = existing.filter((m) => m.manual || (start && days(m.date, start) <= 4));
  const used = new Set<number>();
  const seen = new Set<string>();
  return imported.filter((x) => {
    if (seen.has(x.id) || (start && x.date >= start)) return false;
    seen.add(x.id);
    const i = near.findIndex((m, j) => !used.has(j) && Math.abs(m.amount - x.amount) < 0.005 && days(m.date, x.date) <= (m.manual ? 1 : 4));
    if (i < 0) return true;
    used.add(i);
    return false;
  });
}
