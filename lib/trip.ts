/**
 * Modalità viaggio: dal giorno in cui la attivi a quando la chiudi, ogni spesa prende l'etichetta del
 * viaggio e la sera arriva il conto. Logica pura (testata in trip.test.ts); Redis e Telegram in trip-store.ts.
 */

import type { Movement } from "./flows";
import { escapeHtml, money } from "./spend-notify";
import { displayParty } from "./party";

export type Trip = { name: string; since: string; until: string | null; startedAt: string };

/** Dopo la fine del viaggio si aspettano ancora questi giorni le spese con la carta contabilizzate in ritardo. */
export const LATE_DAYS = 5;

/** Il giorno della spesa: per le carte quello dell'acquisto, non quello in cui la banca la contabilizza. */
export const spendDay = (m: Movement) => (m.info?.opDate && m.info.opDate <= m.date ? m.info.opDate : m.date);

const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

/** Le spese del viaggio: uscite fatte tra l'inizio e la fine (o oggi). */
export function tripSpends(moves: Movement[], t: Trip, today: string): Movement[] {
  const end = t.until ?? today;
  return moves.filter((m) => m.kind === "out" && m.amount < 0 && spendDay(m) >= t.since && spendDay(m) <= end).sort((a, b) => spendDay(a).localeCompare(spendDay(b)));
}

/** Si cercano ancora spese da etichettare: viaggio in corso o finito da pochi giorni. */
export const tripOpen = (t: Trip | null, today: string): t is Trip => !!t && (!t.until || daysBetween(t.until, today) <= LATE_DAYS);

export type TripSummary = { days: number; total: number; today: number; perDay: number; count: number; biggest: Movement | null };

export function tripSummary(moves: Movement[], t: Trip, today: string): TripSummary {
  const spends = tripSpends(moves, t, today).filter((m) => m.currency === "EUR");
  const end = t.until ?? today;
  const days = Math.max(1, daysBetween(t.since, end) + 1);
  const total = spends.reduce((s, m) => s - m.amount, 0);
  const todays = spends.filter((m) => spendDay(m) === today).reduce((s, m) => s - m.amount, 0);
  const biggest = spends.reduce<Movement | null>((a, m) => (!a || m.amount < a.amount ? m : a), null);
  return { days, total, today: todays, perDay: total / days, count: spends.length, biggest };
}

const eur = (n: number) => escapeHtml(money(n));

/** Il conto della sera su Telegram (HTML). */
export function tripEveningMessage(t: Trip, s: TripSummary): string {
  const lines = [
    `🧳 <b>${escapeHtml(t.name)}</b> · giorno ${s.days}`,
    `Oggi <b>${eur(s.today)}</b> · in tutto <b>${eur(s.total)}</b>`,
    `${eur(s.perDay)} al giorno, ${s.count} ${s.count === 1 ? "spesa" : "spese"}`,
  ];
  if (s.biggest) lines.push(`La più grande: ${eur(-s.biggest.amount)} a ${escapeHtml(displayParty(s.biggest.party))}`);
  lines.push("", "<i>Le spese con la carta possono arrivare dalla banca anche un paio di giorni dopo.</i>");
  return lines.join("\n");
}

/** Stato del viaggio come risposta a /viaggio (HTML). */
export function tripStatusMessage(t: Trip | null, s: TripSummary | null): string {
  if (!t) return "🧳 <b>Nessun viaggio in corso</b>\nScrivi <code>/viaggio Lisbona 2026</code>: da oggi ogni spesa prende quell’etichetta e la sera ti mando il conto.";
  const head = t.until ? `🏁 <b>${escapeHtml(t.name)}</b>, finito` : `🧳 <b>${escapeHtml(t.name)}</b>, in corso`;
  const lines = [head];
  if (s) lines.push(`${s.days} ${s.days === 1 ? "giorno" : "giorni"}, ${eur(s.total)} in tutto, ${eur(s.perDay)} al giorno (${s.count} ${s.count === 1 ? "spesa" : "spese"})`);
  if (!t.until) lines.push("", "Per chiuderlo: <code>/viaggio fine</code>.");
  return lines.join("\n");
}
