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
};

export type CreditStatus = {
  credit: Credit;
  received: number;
  remaining: number;
  repaid: Movement[];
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

const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Quanto è tornato di ogni credito: le entrate in EUR dalla stessa persona, dal giorno dell'anticipo in poi,
 * vanno ai suoi crediti più vecchi; ogni entrata si usa una volta sola. Quelli chiusi a mano restano chiusi.
 */
export function creditStatuses(credits: Credit[], moves: Movement[], today: string): CreditStatus[] {
  const incoming = moves.filter((m) => m.amount > 0 && m.currency === "EUR" && m.kind !== "internal" && !m.info?.pending).sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  const open = credits.filter((c) => c.closed?.how !== "manual").sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));
  const got = new Map<string, { received: number; repaid: Movement[] }>(credits.map((c) => [c.id, { received: 0, repaid: [] }]));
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
      left -= take;
    }
  }
  return credits
    .map((c) => {
      const g = got.get(c.id)!;
      const manual = c.closed?.how === "manual";
      const remaining = manual ? 0 : r2(Math.max(0, c.amount - g.received));
      return { credit: c, received: g.received, remaining, repaid: g.repaid, settled: manual || remaining <= 0.005, days: Math.max(0, daysBetween(c.date, today)) };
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
