import "server-only";
import { catOptsOf } from "./categories";
import { kv } from "./store";
import type { Deadline, DueItem } from "./deadlines";
import { buildCalendar, dueReminders, reminderMessage } from "./deadlines";
import type { Overview } from "./overview";
import { recurringSaving, recurringSpending } from "./budget";
import { nextInstallment } from "./next-pay";
import { displayParty } from "./party";
import { sendTelegram, telegramChat, telegramConfigured } from "./telegram";

export type { Deadline } from "./deadlines";

const KEY = "saldi:deadlines";
const SENT = "saldi:deadlines:sent";

export async function listDeadlines(): Promise<Deadline[]> {
  const r = kv();
  if (!r) return [];
  const data = await r.hgetall<Record<string, Deadline>>(KEY);
  return Object.values(data ?? {}).sort((a, b) => a.date.localeCompare(b.date));
}

export async function getDeadline(id: string): Promise<Deadline | null> {
  const r = kv();
  if (!r) return null;
  return (await r.hget<Deadline>(KEY, id)) ?? null;
}

export async function saveDeadline(d: Deadline): Promise<void> {
  const r = kv();
  if (!r) throw new Error("Storage non configurato");
  await r.hset(KEY, { [d.id]: d });
}

export async function removeDeadline(id: string): Promise<void> {
  const r = kv();
  if (!r) return;
  await r.hdel(KEY, id);
}

/** Il calendario con le scadenze manuali e quelle ricavate da carte, debiti, spese ricorrenti e buoni. */
export function calendarFor(o: Overview, manual: Deadline[], today: string, horizon = 90): DueItem[] {
  const moves = o.moves;
  const recurring = recurringSpending(moves, today, catOptsOf(o));
  // Una rata che non si riconosce come spesa fissa (una sola letta, date irregolari) si prende dal debito
  const rates = o.debts.flatMap((d) => {
    if (!d.installment || d.amount <= 0 || recurring.some((r) => r.category === "rate" && Math.abs(r.amount - d.installment!) <= d.installment! * 0.1)) return [];
    const next = nextInstallment(moves, d.installment, today, d.name);
    return next && next.days >= 0 ? [{ key: `rata-${d.id}`, party: `Rata ${d.name}`, amount: next.amount ?? d.installment, next: next.date, category: "rate" as const }] : [];
  });
  return buildCalendar(
    manual,
    {
      cards: o.cards,
      debts: o.debts,
      recurring: [...recurring, ...rates],
      saving: recurringSaving(o.rawMoves ?? moves, today),
      bonds: o.bonds,
    },
    today,
    horizon,
    displayParty,
  );
}

/** Manda su Telegram i promemoria di oggi, una volta per scadenza. Restituisce quanti ne ha mandati. */
export async function sendDeadlineReminders(items: DueItem[], today: string): Promise<number> {
  const r = kv();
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
