import "server-only";
import { redis } from "./store";
import type { Overview } from "./overview";
import { catOptsOf } from "./categories";
import { recurringSpending } from "./budget";
import { displayParty } from "./party";
import { sendTelegram, telegramChat, telegramConfigured } from "./telegram";
import { MEAL_DEFAULT, type MealUse, type MealWalletSettings } from "./meal-wallet";
import type { SavingAction } from "./savings-log";
import { subReminderMessage, subReminders, type SubMark } from "./sub-reminders";

/**
 * Salvataggio delle funzioni piccole: buoni pasto (impostazioni e buoni usati), registro dei risparmi
 * ottenuti e segni "da disdire"/"da rivedere" sugli abbonamenti, con il loro promemoria su Telegram.
 */

const MEAL = "saldi:meal:wallet";
const MEAL_USES = "saldi:meal:uses";
const SAVINGS = "saldi:savings";
const SUB_MARKS = "saldi:subs:marks";
const SUB_SENT = "saldi:subs:sent";

const need = () => {
  const r = redis();
  if (!r) throw new Error("Storage non configurato");
  return r;
};

// --- Buoni pasto ---

/** Le impostazioni salvate, o null se il conto dei buoni non è ancora stato aperto. */
export async function getMealSettings(): Promise<MealWalletSettings | null> {
  const s = await redis()?.get<MealWalletSettings>(MEAL).catch(() => null);
  return s ? { ...MEAL_DEFAULT, ...s } : null;
}
export async function saveMealSettings(s: MealWalletSettings): Promise<void> {
  await need().set(MEAL, s);
}
export async function listMealUses(): Promise<MealUse[]> {
  const data = (await redis()?.hgetall<Record<string, MealUse>>(MEAL_USES).catch(() => null)) ?? {};
  return Object.values(data).sort((a, b) => b.date.localeCompare(a.date));
}
export async function addMealUse(u: MealUse): Promise<void> {
  await need().hset(MEAL_USES, { [u.id]: u });
}
export async function removeMealUse(id: string): Promise<void> {
  await redis()?.hdel(MEAL_USES, id);
}

// --- Registro dei risparmi ---

export async function listSavings(): Promise<SavingAction[]> {
  const data = (await redis()?.hgetall<Record<string, SavingAction>>(SAVINGS).catch(() => null)) ?? {};
  return Object.values(data);
}
export async function saveSaving(a: SavingAction): Promise<void> {
  await need().hset(SAVINGS, { [a.id]: a });
}
export async function removeSaving(id: string): Promise<void> {
  await redis()?.hdel(SAVINGS, id);
}

// --- Abbonamenti da disdire o da rivedere ---

export async function listSubMarks(): Promise<Record<string, SubMark>> {
  return (await redis()?.hgetall<Record<string, SubMark>>(SUB_MARKS).catch(() => null)) ?? {};
}
export async function setSubMark(key: string, mark: SubMark | null): Promise<void> {
  if (mark) await need().hset(SUB_MARKS, { [key]: mark });
  else await redis()?.hdel(SUB_MARKS, key);
}

/** Manda su Telegram i promemoria degli abbonamenti segnati, una volta per rinnovo. Restituisce quanti. */
export async function sendSubReminders(o: Overview, today: string): Promise<number> {
  const r = redis();
  if (!r || !telegramConfigured() || !(await telegramChat())) return 0;
  const marks = await listSubMarks();
  if (!Object.keys(marks).length) return 0;
  const sent = (await r.hgetall<Record<string, string>>(SUB_SENT)) ?? {};
  const due = subReminders(recurringSpending(o.rawMoves ?? o.moves, today, catOptsOf(o)), marks, today, sent);
  if (!due.length) return 0;
  if (!(await sendTelegram(subReminderMessage(due, displayParty)))) return 0;
  await r.hset(SUB_SENT, Object.fromEntries(due.map((d) => [d.sentKey, today])));
  const old = Object.entries(sent).filter(([, day]) => day < `${Number(today.slice(0, 4)) - 1}${today.slice(4)}`).map(([k]) => k);
  if (old.length) await r.hdel(SUB_SENT, ...old);
  return due.length;
}
