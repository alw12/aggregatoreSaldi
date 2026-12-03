/**
 * Avvisi Telegram sulle spese: quali movimenti sono nuovi e il testo del messaggio.
 * Logica pura (testata in spend-notify.test.ts); invio e Redis sono in spend-alerts.ts e telegram.ts.
 */

import type { Movement } from "./flows";
import { moveDetails, type Channel } from "./move-details";
import { categorize, CATEGORIES, type CatOpts } from "./categories";
import { partyKey } from "./party";

/** Una spesa già comunicata, per id del movimento. */
export type SentSpend = { fp: string; date: string };
/** Un pagamento arrivato in tempo reale dal telefono (Comandi di iPhone, Wallet), prima che lo mostri la banca. */
export type LiveSpend = { id: string; cents: number; date: string; merchant: string };

/** Si avvisano solo le spese degli ultimi giorni: le carte vengono contabilizzate anche 2-3 giorni dopo. */
export const RECENT_DAYS = 4;
/** Oltre questo numero di spese nuove in una volta arriva un solo messaggio con l'elenco. */
export const MAX_SINGLE = 5;

const shiftDay = (iso: string, days: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

const cents = (amount: number) => Math.round(Math.abs(amount) * 100);

/** Conto, importo e controparte: resta uguale quando un movimento in attesa diventa contabilizzato con un id nuovo. */
export const fingerprint = (m: Movement) => `${m.account}|${m.currency}|${cents(m.amount)}|${partyKey(m.party)}`;

export type SpendPick = {
  notify: Movement[]; // da comunicare
  silent: Movement[]; // nuovi per id, ma già comunicati in un'altra forma: si segnano senza messaggio
  usedLive: string[]; // pagamenti dal telefono ritrovati tra i movimenti della banca
};

/**
 * Le uscite nuove: dal giorno di attivazione `since` e degli ultimi giorni, mai comunicate. Un movimento che
 * prende il posto di uno già comunicato (stessa impronta, il vecchio non c'è più: era in attesa) o che
 * corrisponde a un pagamento già arrivato dal telefono (stesso importo, pochi giorni dopo) non si ripete.
 */
export function pickNewSpending(moves: Movement[], sent: Record<string, SentSpend>, live: LiveSpend[], since: string, today: string): SpendPick {
  const recent = shiftDay(today, -RECENT_DAYS);
  const cutoff = since > recent ? since : recent;
  const present = new Set(moves.map((m) => m.id));
  const replaced = new Map<string, number>();
  for (const [id, s] of Object.entries(sent)) if (!present.has(id)) replaced.set(s.fp, (replaced.get(s.fp) ?? 0) + 1);
  const liveLeft = [...live].sort((a, b) => a.date.localeCompare(b.date));
  const out: SpendPick = { notify: [], silent: [], usedLive: [] };

  const candidates = moves.filter((m) => m.kind === "out" && m.amount < 0 && m.date >= cutoff && !sent[m.id]).sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  for (const m of candidates) {
    const fp = fingerprint(m);
    const n = replaced.get(fp) ?? 0;
    if (n > 0) {
      replaced.set(fp, n - 1);
      out.silent.push(m);
      continue;
    }
    // La banca contabilizza il giorno stesso o qualche giorno dopo il pagamento (mai prima, salvo fusi orari)
    const i = m.currency === "EUR" ? liveLeft.findIndex((l) => l.cents === cents(m.amount) && m.date >= shiftDay(l.date, -1) && m.date <= shiftDay(l.date, 6)) : -1;
    if (i >= 0) {
      out.usedLive.push(liveLeft[i].id);
      liveLeft.splice(i, 1);
      out.silent.push(m);
      continue;
    }
    out.notify.push(m);
  }
  return out;
}

export const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function money(n: number, currency = "EUR"): string {
  try {
    return new Intl.NumberFormat("it-IT", { style: "currency", currency, useGrouping: "always" }).format(n).replace(/ /g, " ");
  } catch {
    return `${n.toFixed(2)} ${currency}`;
  }
}

const SHORT_CHANNEL: Record<Channel, string | null> = {
  online: "online",
  store: "di persona",
  atm: "prelievo",
  card: "con carta",
  transfer: "bonifico",
  debit: "addebito diretto",
  unknown: null,
};

function dayLabel(date: string, today: string): string {
  if (date === today) return "oggi";
  if (date === shiftDay(today, -1)) return "ieri";
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("it-IT", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}

const monthName = (month: string) => new Date(`${month}-01T00:00:00Z`).toLocaleDateString("it-IT", { month: "long", timeZone: "UTC" });

/** Totale del mese per la stessa categoria, per dare un'idea di quanto si sta spendendo. */
function monthTotal(all: Movement[], month: string, key: string, cat: CatOpts): number {
  let total = 0;
  for (const m of all) if (m.kind === "out" && m.currency === "EUR" && m.date.startsWith(month) && categorize(m, cat) === key) total -= m.amount;
  return total;
}

/** Messaggio (HTML di Telegram) per una spesa letta dalla banca: quanto, dove, quando, come, categoria e conto. */
export function spendMessage(m: Movement, today: string, all: Movement[] = [], cat: CatOpts = {}): string {
  const d = moveDetails(m);
  const key = categorize(m, cat);
  const label = CATEGORIES[key].label;
  const lines = [`💸 <b>${escapeHtml(money(-m.amount, m.currency))}</b> · ${escapeHtml(d.merchant)}`];
  const when = [dayLabel(d.date, today), d.time && `alle ${d.time}`].filter(Boolean).join(" ");
  const where = [d.place && `📍 ${escapeHtml(d.place)}`, `🕘 ${when}`, SHORT_CHANNEL[d.channel]].filter(Boolean).join(" · ");
  lines.push(where);
  if (d.original) lines.push(`🌍 ${escapeHtml(d.original)}`);
  lines.push(`🏷 ${escapeHtml(label)} · ${escapeHtml(m.account)}`);
  if (m.currency === "EUR" && key !== "altro") {
    const month = m.date.slice(0, 7);
    lines.push(`📊 ${escapeHtml(label)} a ${monthName(month)}: ${escapeHtml(money(monthTotal(all, month, key, cat)))}`);
  }
  if (d.pending) lines.push("⏳ In attesa di contabilizzazione");
  if (d.mapQuery) lines.push(`<a href="https://www.google.com/maps/search/?api=1&amp;query=${encodeURIComponent(d.mapQuery)}">Apri sulla mappa</a>`);
  return lines.join("\n");
}

/** Un solo messaggio quando le spese nuove sono tante (es. la prima lettura dopo giorni). */
export function spendSummary(moves: Movement[], today: string): string {
  const eur = moves.filter((m) => m.currency === "EUR").reduce((s, m) => s - m.amount, 0);
  const rows = moves.slice(-15).map((m) => {
    const d = moveDetails(m);
    return `• ${escapeHtml(money(-m.amount, m.currency))} ${escapeHtml(d.merchant)}${d.place ? ` (${escapeHtml(d.place)})` : ""}, ${dayLabel(d.date, today)}`;
  });
  const more = moves.length > rows.length ? [`…e altre ${moves.length - rows.length}`] : [];
  return [`💸 <b>${moves.length} spese nuove</b>, ${escapeHtml(money(eur))} in tutto`, ...rows, ...more].join("\n");
}

/** Messaggio per un pagamento arrivato dal telefono nel momento in cui avviene. */
export function liveMessage(p: { amount: number; currency: string; merchant: string; card?: string; place?: string; time: string }, cat: CatOpts = {}): string {
  const key = categorize({ party: p.merchant, amount: -p.amount, currency: p.currency }, cat);
  const lines = [`💳 <b>${escapeHtml(money(p.amount, p.currency))}</b> · ${escapeHtml(p.merchant)}`];
  lines.push([p.place && `📍 ${escapeHtml(p.place)}`, `🕘 ${p.time}`, p.card && escapeHtml(p.card)].filter(Boolean).join(" · "));
  lines.push(`🏷 ${escapeHtml(CATEGORIES[key].label)}`);
  return lines.join("\n");
}

/**
 * Importo come lo scrive il telefono: "12,50 €", "€12.50", "1.234,56 €", "EUR 7", "-3,20". Restituisce il valore
 * assoluto e la valuta (EUR se non indicata), o null se non si capisce.
 */
export function parseAmount(raw: unknown): { amount: number; currency: string } | null {
  if (typeof raw === "number") return Number.isFinite(raw) && raw !== 0 ? { amount: Math.abs(raw), currency: "EUR" } : null;
  if (typeof raw !== "string") return null;
  const s = raw.trim();
  const currency = /\$|\busd\b/i.test(s) ? "USD" : /£|\bgbp\b/i.test(s) ? "GBP" : /\bchf\b/i.test(s) ? "CHF" : s.match(/\b([A-Z]{3})\b/)?.[1] ?? "EUR";
  let n = s.replace(/[^\d.,]/g, "");
  if (!/\d/.test(n)) return null;
  const lastDot = n.lastIndexOf(".");
  const lastComma = n.lastIndexOf(",");
  if (lastDot >= 0 && lastComma >= 0) {
    // Entrambi: l'ultimo separa i decimali
    const dec = lastDot > lastComma ? "." : ",";
    n = n.replace(dec === "." ? /,/g : /\./g, "").replace(dec, ".");
  } else if (lastComma >= 0 || lastDot >= 0) {
    const sep = lastComma >= 0 ? "," : ".";
    const parts = n.split(sep);
    // "1.234" o "1,234,567": migliaia; "12,5" o "12.50": decimali
    const thousands = parts.length > 2 || parts[parts.length - 1].length === 3;
    n = thousands ? parts.join("") : `${parts.slice(0, -1).join("")}.${parts[parts.length - 1]}`;
  }
  const amount = Number(n);
  return Number.isFinite(amount) && amount > 0 ? { amount: Math.round(amount * 100) / 100, currency } : null;
}
