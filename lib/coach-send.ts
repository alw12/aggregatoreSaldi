import "server-only";
import { redis } from "./store";
import type { Overview } from "./overview";
import { todayRome } from "./history";
import { sendTelegram, telegramChat, telegramConfigured } from "./telegram";
import { coachReply } from "./bot-replies";

/** Il lunedì dalle 8 (ora di Roma): il primo controllo utile manda l'assistente del budget, una volta sola. */
export const COACH_DAY = 1; // lunedì
export const COACH_HOUR = 8;

const KEY = (day: string) => `saldi:tg:coach:${day}`;

/** Giorno della settimana (0 = domenica) e ora a Roma. */
export function romeClock(now = new Date()): { weekday: number; hour: number } {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Rome", weekday: "short", hour: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const wd = parts.find((p) => p.type === "weekday")?.value ?? "";
  return { weekday: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(wd), hour: Number(parts.find((p) => p.type === "hour")?.value ?? 0) };
}

/**
 * Manda su Telegram il messaggio settimanale dell'assistente, se è lunedì dalle 8 in poi e non è già partito oggi.
 * La prenotazione (SET NX) evita due invii da due controlli insieme; se Telegram non risponde si toglie e ci si
 * riprova al controllo dopo. Restituisce true se il messaggio è partito adesso.
 */
export async function sendWeeklyCoach(load: () => Promise<Overview>, now = new Date()): Promise<boolean> {
  const r = redis();
  const { weekday, hour } = romeClock(now);
  if (!r || weekday !== COACH_DAY || hour < COACH_HOUR || !telegramConfigured() || !(await telegramChat())) return false;
  const today = todayRome(now);
  if (!(await r.set(KEY(today), now.toISOString(), { nx: true, ex: 8 * 86_400 }))) return false;
  try {
    const reply = coachReply(await load(), today);
    if (await sendTelegram(reply.text, reply.buttons)) return true;
  } catch {
    // si riprova al prossimo controllo
  }
  await r.del(KEY(today)).catch(() => undefined);
  return false;
}
