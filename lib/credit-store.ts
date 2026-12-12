import "server-only";
import { redis } from "./store";
import type { Movement } from "./flows";
import { todayRome } from "./history";
import { creditStatuses, owedMessage, repaidMessage, type Credit, type CreditStatus } from "./credits";
import { sendTelegram, telegramChat, telegramConfigured } from "./telegram";
import { romeClock, COACH_DAY, COACH_HOUR } from "./coach-send";
import { BACK } from "./bot-commands";

export type { Credit } from "./credits";

const KEY = "saldi:credits";

export async function listCredits(): Promise<Credit[]> {
  const r = redis();
  if (!r) return [];
  return Object.values((await r.hgetall<Record<string, Credit>>(KEY)) ?? {});
}

export async function getCredit(id: string): Promise<Credit | null> {
  return (await redis()?.hget<Credit>(KEY, id)) ?? null;
}

export async function saveCredit(c: Credit): Promise<void> {
  const r = redis();
  if (!r) throw new Error("Storage non configurato");
  await r.hset(KEY, { [c.id]: c });
}

export async function removeCredit(id: string): Promise<void> {
  await redis()?.hdel(KEY, id);
}

/** Un credito nuovo da una spesa (o a mano, senza `m`). L'importo, se manca, è tutta la spesa. */
export function newCredit(person: string, amount: number | null, m: Movement | null, date?: string, note?: string | null): Credit {
  const value = amount ?? (m ? -m.amount : 0);
  return {
    id: crypto.randomUUID().slice(0, 12),
    person: person.replace(/\s+/g, " ").trim().slice(0, 60),
    amount: Math.round(Math.abs(value) * 100) / 100,
    date: m?.date ?? date ?? todayRome(),
    note: note?.trim().slice(0, 140) || null,
    moveId: m?.id ?? null,
    party: m?.party ?? null,
    createdAt: new Date().toISOString(),
    closed: null,
  };
}

export async function loadCreditStatuses(moves: Movement[], today = todayRome()): Promise<CreditStatus[]> {
  return creditStatuses(await listCredits().catch(() => []), moves, today);
}

/**
 * Dopo ogni lettura dei movimenti: i crediti appena restituiti si chiudono e arriva un messaggio su Telegram.
 * Si chiudono anche senza Telegram, così il messaggio non arriva in ritardo quando lo colleghi.
 */
export async function notifyRepayments(moves: Movement[]): Promise<number> {
  const r = redis();
  if (!r) return 0;
  const statuses = await loadCreditStatuses(moves);
  const done = statuses.filter((s) => s.settled && !s.credit.closed);
  if (!done.length) return 0;
  const tg = telegramConfigured() && !!(await telegramChat());
  let sent = 0;
  for (const s of done) {
    const date = s.repaid.at(-1)?.date ?? todayRome();
    await saveCredit({ ...s.credit, closed: { date, how: "auto" } });
    // Rimborsi solo a mano (contanti): li hai scritti tu, niente messaggio
    if (tg && s.repaid.length && (await sendTelegram(repaidMessage(s), [[{ text: "💸 Da ricevere", data: "c:daricevere" }, ...BACK]]).catch(() => false))) sent++;
  }
  return sent;
}

/** Il lunedì mattina, una volta: chi ti deve ancora dei soldi da almeno una settimana. */
export async function sendCreditReminder(moves: Movement[], now = new Date()): Promise<boolean> {
  const r = redis();
  const { weekday, hour } = romeClock(now);
  if (!r || weekday !== COACH_DAY || hour < COACH_HOUR || !telegramConfigured() || !(await telegramChat())) return false;
  const today = todayRome(now);
  const text = owedMessage(await loadCreditStatuses(moves, today), 7);
  if (!text) return false;
  const key = `saldi:tg:credits:${today}`;
  if (!(await r.set(key, 1, { nx: true, ex: 8 * 86_400 }))) return false;
  try {
    if (await sendTelegram(text, [[{ text: "💸 Da ricevere", data: "c:daricevere" }, ...BACK]])) return true;
  } catch {
    // si riprova al controllo dopo
  }
  await r.del(key).catch(() => undefined);
  return false;
}
