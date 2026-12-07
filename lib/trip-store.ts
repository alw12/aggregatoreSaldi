import "server-only";
import { redis } from "./store";
import type { Movement } from "./flows";
import { todayRome } from "./history";
import { addTagMany } from "./tag-store";
import { cleanTag } from "./tags";
import { tripEveningMessage, tripOpen, tripSpends, tripSummary, type Trip } from "./trip";
import { sendTelegram, telegramChat, telegramConfigured } from "./telegram";
import { BACK } from "./bot-commands";

export type { Trip } from "./trip";

const KEY = "saldi:trip";
/** Movimenti già etichettati dal viaggio: se togli l'etichetta a mano non torna. */
const SEEN = "saldi:trip:seen";

export async function getTrip(): Promise<Trip | null> {
  return (await redis()?.get<Trip>(KEY).catch(() => null)) ?? null;
}

/** Comincia un viaggio da oggi (chiude quello di prima, se c'era). */
export async function startTrip(name: string, today = todayRome()): Promise<Trip> {
  const r = redis();
  if (!r) throw new Error("Storage non configurato");
  const clean = cleanTag(name);
  if (!clean) throw new Error("Scrivi il nome del viaggio, es. Lisbona 2026");
  const t: Trip = { name: clean, since: today, until: null, startedAt: new Date().toISOString() };
  await r.set(KEY, t);
  await r.del(SEEN);
  return t;
}

/** Chiude il viaggio oggi; le spese contabilizzate nei giorni dopo prendono ancora l'etichetta. */
export async function endTrip(today = todayRome()): Promise<Trip | null> {
  const r = redis();
  const t = await getTrip();
  if (!r || !t || t.until) return t;
  const done = { ...t, until: today };
  await r.set(KEY, done);
  return done;
}

/** Dà l'etichetta del viaggio alle sue spese non ancora viste. Restituisce quante. */
export async function tagTripSpends(moves: Movement[], today = todayRome()): Promise<number> {
  const r = redis();
  const t = await getTrip();
  if (!r || !tripOpen(t, today)) return 0;
  const seen = (await r.hgetall<Record<string, number>>(SEEN)) ?? {};
  const fresh = tripSpends(moves, t, today).filter((m) => !seen[m.id]);
  if (!fresh.length) return 0;
  const n = await addTagMany(fresh, t.name);
  await r.hset(SEEN, Object.fromEntries(fresh.map((m) => [m.id, 1])));
  return n;
}

/** La sera, a viaggio in corso: il conto del giorno su Telegram, una volta. */
export async function sendTripEvening(moves: Movement[], now = new Date()): Promise<boolean> {
  const r = redis();
  const t = await getTrip();
  if (!r || !t || t.until || !telegramConfigured() || !(await telegramChat())) return false;
  const today = todayRome(now);
  const key = `saldi:tg:trip:${today}`;
  if (!(await r.set(key, 1, { nx: true, ex: 3 * 86_400 }))) return false;
  try {
    await tagTripSpends(moves, today).catch(() => 0);
    if (await sendTelegram(tripEveningMessage(t, tripSummary(moves, t, today)), [[{ text: "🏁 Fine viaggio", data: "c:viaggiofine" }, ...BACK]])) return true;
  } catch {
    // si riprova al prossimo job
  }
  await r.del(key).catch(() => undefined);
  return false;
}
