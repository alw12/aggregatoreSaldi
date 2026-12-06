import "server-only";
import { redis } from "./store";
import type { Deadline, DueItem } from "./deadlines";
import { buildCalendar, dueReminders, reminderMessage } from "./deadlines";
import type { Overview } from "./overview";
import { recurringSpending } from "./budget";
import { displayParty } from "./party";
import { sendTelegram, telegramChat, telegramConfigured } from "./telegram";

export type { Deadline } from "./deadlines";

const KEY = "saldi:deadlines";
const SENT = "saldi:deadlines:sent";

export async function listDeadlines(): Promise<Deadline[]> {
  const r = redis();
  if (!r) return [];
  const data = await r.hgetall<Record<string, Deadline>>(KEY);
  return Object.values(data ?? {}).sort((a, b) => a.date.localeCompare(b.date));
}

export async function getDeadline(id: string): Promise<Deadline | null> {
  const r = redis();
  if (!r) return null;
  return (await r.hget<Deadline>(KEY, id)) ?? null;
}

export async function saveDeadline(d: Deadline): Promise<void> {
  const r = redis();
  if (!r) throw new Error("Storage non configurato");
  await r.hset(KEY, { [d.id]: d });
}

export async function removeDeadline(id: string): Promise<void> {
  const r = redis();
  if (!r) return;
  await r.hdel(KEY, id);
}

/** Il calendario con le scadenze manuali e quelle ricavate da carte, debiti, spese ricorrenti e buoni. */
export function calendarFor(o: Overview, manual: Deadline[], today: string, horizon = 90): DueItem[] {
  const installments = o.debts.flatMap((d) => (d.installment ? [d.installment] : []));
  return buildCalendar(
    manual,
    {
      cards: o.cards,
      debts: o.debts,
      recurring: recurringSpending(o.moves, today, { installments, rules: o.catRules }).filter((r) => r.category !== "rate"),
      bonds: o.bonds,
    },
    today,
    horizon,
    displayParty,
  );
}

/** Manda su Telegram i promemoria di oggi, una volta per scadenza. Restituisce quanti ne ha mandati. */
export async function sendDeadlineReminders(items: DueItem[], today: string): Promise<number> {
  const r = redis();
  if (!r || !telegramConfigured() || !(await telegramChat())) return 0;
  const sent = (await r.hgetall<Record<string, string>>(SENT)) ?? {};
  const due = dueReminders(items, today, sent);
  if (!due.length) return 0;
  if (!(await sendTelegram(reminderMessage(due, today)))) return 0;
  await r.hset(SENT, Object.fromEntries(due.map((i) => [i.key, today])));
  // Le chiavi contengono la data della scadenza: dopo due mesi non servono più
  const old = Object.keys(sent).filter((k) => (k.split(":").at(-1) ?? "") < shiftBack(today, 60));
  if (old.length) await r.hdel(SENT, ...old);
  return due.length;
}

function shiftBack(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}
