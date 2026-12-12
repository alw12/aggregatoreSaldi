/**
 * Abbonamenti da disdire o da rivedere: li segni dalla pagina Abbonamenti e N giorni prima del rinnovo
 * arriva un promemoria su Telegram. Logica pura (testata in sub-reminders.test.ts); il salvataggio è in
 * sub-reminders-store.ts.
 */

import type { Recurring } from "./budget";
import { daysUntil } from "./deadlines";
import { partyKey } from "./party";

export type SubStatus = "disdire" | "rivedere";
export const SUB_STATUS_LABELS: Record<SubStatus, string> = { disdire: "da disdire", rivedere: "da rivedere" };
export const SUB_REMIND_DEFAULT = 3;

/** Il segno su un abbonamento, per controparte (resta anche se il prezzo cambia). */
export type SubMark = { status: SubStatus; remindDays: number; at: string };

export const subMarkKey = (r: Pick<Recurring, "party">) => partyKey(r.party);

export type SubReminder = { key: string; sentKey: string; party: string; next: string; amount: number; status: SubStatus; daysLeft: number };

/** I promemoria da mandare oggi: abbonamenti segnati con il rinnovo entro i giorni di preavviso, non ancora mandati. */
export function subReminders(items: Recurring[], marks: Record<string, SubMark>, today: string, sent: Record<string, string> = {}): SubReminder[] {
  const out: SubReminder[] = [];
  for (const r of items) {
    const key = subMarkKey(r);
    const mark = key ? marks[key] : undefined;
    if (!key || !mark) continue;
    const left = daysUntil(today, r.next);
    const sentKey = `${key}:${r.next}`;
    if (left < 0 || left > mark.remindDays || sent[sentKey]) continue;
    out.push({ key, sentKey, party: r.party, next: r.next, amount: r.amount, status: mark.status, daysLeft: left });
  }
  return out.sort((a, b) => a.next.localeCompare(b.next));
}

const eur = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" }).format(n);
const esc = (s: string) => s.replace(/[<>&]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" })[c]!);

/** Messaggio Telegram (HTML). `name` rende leggibile la controparte. */
export function subReminderMessage(list: SubReminder[], name: (party: string) => string = (p) => p): string {
  const when = (d: number) => (d === 0 ? "oggi" : d === 1 ? "domani" : `tra ${d} giorni`);
  const lines = list.map((r) => `• <b>${esc(name(r.party))}</b> (${SUB_STATUS_LABELS[r.status]}): si rinnova ${when(r.daysLeft)}, ${eur(r.amount)}`);
  return `🔁 <b>${list.length === 1 ? "Abbonamento da sistemare" : "Abbonamenti da sistemare"}</b>\n${lines.join("\n")}\nSe lo tieni, togli il segno da Abbonamenti.`;
}
