/**
 * Soldi da ricevere: spese anticipate per qualcuno ("la cena per Marco") e i bonifici con cui te li
 * restituisce, riconosciuti dal nome. Logica pura (testata in credits.test.ts); Redis e Telegram in credit-store.ts.
 */

import type { Movement } from "./flows";
import { displayParty } from "./party";
import { escapeHtml, money } from "./spend-notify";

export type Credit = {
  id: string;
  person: string;
  amount: number;
  date: string; // quando hai anticipato
  note: string | null;
  moveId: string | null; // la spesa da cui nasce, se c'è
  party: string | null; // dove (la controparte della spesa)
  createdAt: string;
  /** Chiuso: restituito (riconosciuto dai movimenti) o segnato a mano. */
  closed: { date: string; how: "auto" | "manual" } | null;
  /** Rimborsi registrati a mano (contanti, app…), anche parziali: contano prima dei bonifici. */
  payments?: CreditPayment[];
  /** Come è nata la quota, se da una spesa divisa: per mostrarlo accanto al movimento. */
  split?: { mode: SplitMode; with: number } | null;
};

export type CreditPayment = { date: string; amount: number; how: "contanti" | "app" | "altro"; note?: string | null };

export type SplitMode = "uguale" | "percentuale" | "importo";

export type CreditStatus = {
  credit: Credit;
  received: number;
  remaining: number;
  repaid: Movement[];
  /** Quanto di ogni entrata in `repaid` è andato a questo credito (stesso ordine). */
  repaidParts: number[];
  /** Rimborsi registrati a mano (contanti, app). */
  manualReceived: number;
  settled: boolean;
  days: number; // da quanto aspetti
};

const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase();

/** Le parole del nome (almeno 3 lettere) devono comparire tutte nella controparte o nella causale. */
export function personMatches(person: string, m: Movement): boolean {
  const words = norm(person).split(/[^a-z0-9]+/).filter((w) => w.length >= 3);
  if (!words.length) return false;
  const hay = ` ${norm(`${m.party} ${displayParty(m.party)} ${m.info?.text ?? ""}`).replace(/[^a-z0-9]+/g, " ")} `;
  return words.every((w) => hay.includes(` ${w} `) || hay.includes(` ${w}`));
}

const manualOf = (c: Credit) => Math.round((c.payments ?? []).reduce((s, p) => s + p.amount, 0) * 100) / 100;
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Quanto è tornato di ogni credito: le entrate in EUR dalla stessa persona, dal giorno dell'anticipo in poi,
 * vanno ai suoi crediti più vecchi; ogni entrata si usa una volta sola. Quelli chiusi a mano restano chiusi.
 */
export function creditStatuses(credits: Credit[], moves: Movement[], today: string): CreditStatus[] {
  const incoming = moves.filter((m) => m.amount > 0 && m.currency === "EUR" && m.kind !== "internal" && !m.info?.pending).sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  const open = credits.filter((c) => c.closed?.how !== "manual").sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));
  const manual = (c: Credit) => r2((c.payments ?? []).reduce((s, p) => s + p.amount, 0));
  const got = new Map<string, { received: number; repaid: Movement[]; parts: number[] }>(credits.map((c) => [c.id, { received: manual(c), repaid: [], parts: [] }]));
  for (const m of incoming) {
    let left = m.amount;
    for (const c of open) {
      if (left <= 0.005) break;
      const g = got.get(c.id)!;
      const need = c.amount - g.received;
      if (need <= 0.005 || c.date > m.date || !personMatches(c.person, m)) continue;
      const take = Math.min(need, left);
      g.received = r2(g.received + take);
      g.repaid.push(m);
      g.parts.push(r2(take));
      left -= take;
    }
  }
  return credits
    .map((c) => {
      const g = got.get(c.id)!;
      const manual = c.closed?.how === "manual";
      const remaining = manual ? 0 : r2(Math.max(0, c.amount - g.received));
      return {
        credit: c,
        received: g.received,
        remaining,
        repaid: g.repaid,
        repaidParts: g.parts,
        manualReceived: manualOf(c),
        settled: manual || remaining <= 0.005,
        days: Math.max(0, daysBetween(c.date, today)),
      };
    })
    .sort((a, b) => Number(a.settled) - Number(b.settled) || (a.settled ? b.credit.date.localeCompare(a.credit.date) : a.credit.date.localeCompare(b.credit.date)));
}

/** Totale ancora da ricevere, per persona, dal più alto. */
export function owedByPerson(statuses: CreditStatus[]): { person: string; remaining: number; count: number; oldest: number }[] {
  const map = new Map<string, { person: string; remaining: number; count: number; oldest: number }>();
  for (const s of statuses) {
    if (s.settled) continue;
    const key = norm(s.credit.person).trim();
    const p = map.get(key) ?? { person: s.credit.person, remaining: 0, count: 0, oldest: 0 };
    p.remaining = r2(p.remaining + s.remaining);
    p.count++;
    p.oldest = Math.max(p.oldest, s.days);
    map.set(key, p);
  }
  return [...map.values()].sort((a, b) => b.remaining - a.remaining);
}

export type PersonLedger = {
  person: string;
  lent: number; // anticipato in tutto (quote di spese divise comprese)
  returned: number; // già restituito: bonifici riconosciuti e rimborsi a mano
  cash: number; // di cui a mano (contanti, app)
  remaining: number; // ancora da ricevere
  open: number; // crediti aperti
  count: number;
  oldest: number | null; // giorni del credito aperto più vecchio
  last: string; // data dell'ultimo anticipo
};

/**
 * Registro per persona: quanto ti ha dovuto in tutto, quanto ti ha già restituito e quanto manca.
 * Un credito chiuso a mano senza rimborsi registrati conta come restituito per intero.
 */
export function ledgerByPerson(statuses: CreditStatus[]): PersonLedger[] {
  const map = new Map<string, PersonLedger>();
  for (const s of statuses) {
    const key = norm(s.credit.person).trim();
    const p = map.get(key) ?? { person: s.credit.person, lent: 0, returned: 0, cash: 0, remaining: 0, open: 0, count: 0, oldest: null, last: s.credit.date };
    p.lent = r2(p.lent + s.credit.amount);
    p.remaining = r2(p.remaining + s.remaining);
    p.returned = r2(p.returned + (s.credit.amount - s.remaining));
    p.cash = r2(p.cash + Math.min(s.manualReceived, s.credit.amount));
    p.count++;
    if (!s.settled) {
      p.open++;
      p.oldest = Math.max(p.oldest ?? 0, s.days);
    }
    if (s.credit.date > p.last) p.last = s.credit.date;
    map.set(key, p);
  }
  return [...map.values()].sort((a, b) => b.remaining - a.remaining || b.lent - a.lent);
}

/**
 * Quote degli altri in una spesa di `total` euro. `uguale`: parti uguali tra te e le persone (il valore
 * non serve); `percentuale`: la quota di ognuno in %; `importo`: la cifra di ognuno. Errore se le quote
 * superano la spesa. Gli arrotondamenti restano a te.
 */
export function splitShares(total: number, people: { person: string; value: number | null }[], mode: SplitMode): { person: string; amount: number }[] {
  const list = people.map((p) => ({ ...p, person: p.person.replace(/\s+/g, " ").trim() })).filter((p) => p.person);
  if (!list.length) throw new Error("Scrivi con chi hai diviso la spesa");
  if (total <= 0) throw new Error("Importo della spesa non valido");
  let out: { person: string; amount: number }[];
  if (mode === "uguale") {
    const each = Math.floor((total / (list.length + 1)) * 100) / 100;
    out = list.map((p) => ({ person: p.person, amount: each }));
  } else {
    if (list.some((p) => p.value === null || !(p.value > 0))) throw new Error(mode === "percentuale" ? "Scrivi la percentuale di ognuno" : "Scrivi l’importo di ognuno");
    out = list.map((p) => ({ person: p.person, amount: mode === "percentuale" ? Math.floor(total * p.value!) / 100 : r2(p.value!) }));
  }
  const sum = out.reduce((s, p) => s + p.amount, 0);
  if (sum > total + 0.005) throw new Error(mode === "percentuale" ? "Le percentuali superano il 100%" : "Le quote superano la spesa");
  return out;
}

/** "Domenico 30, Antonio" → persone con il valore (se scritto). */
export function parsePeople(raw: string): { person: string; value: number | null }[] {
  return raw
    .split(/[;\n]+|,(?!\d)/)
    .map((x) => x.trim())
    .filter(Boolean)
    .map((x) => {
      const m = x.match(/^(.*?)[\s:=]+(\d+(?:[.,]\d+)?)\s*[%€]?$/);
      return m ? { person: m[1].trim(), value: Number(m[2].replace(",", ".")) } : { person: x, value: null };
    });
}

/** Messaggio Telegram: qualcuno ti ha restituito i soldi. */
export function repaidMessage(s: CreditStatus): string {
  const c = s.credit;
  return [
    `✅ <b>${escapeHtml(c.person)} ti ha restituito ${escapeHtml(money(c.amount))}</b>`,
    `${c.party ? `Per ${escapeHtml(displayParty(c.party))}, ` : ""}anticipati ${s.days === 0 ? "oggi" : s.days === 1 ? "ieri" : `${s.days} giorni fa`}.`,
  ].join("\n");
}

/** Messaggio Telegram con chi ti deve ancora dei soldi (solo crediti aperti da almeno `minDays` giorni). */
export function owedMessage(statuses: CreditStatus[], minDays = 0): string | null {
  const people = owedByPerson(statuses.filter((s) => s.days >= minDays));
  if (!people.length) return null;
  const total = people.reduce((s, p) => s + p.remaining, 0);
  return [
    `💸 <b>Ti devono ancora ${escapeHtml(money(total))}</b>`,
    ...people.map((p) => `• ${escapeHtml(p.person)}: ${escapeHtml(money(p.remaining))}${p.count > 1 ? ` (${p.count} volte)` : ""}, da ${p.oldest} ${p.oldest === 1 ? "giorno" : "giorni"}`),
    "",
    "Quando arriva il bonifico con il loro nome lo segno da solo.",
  ].join("\n");
}
