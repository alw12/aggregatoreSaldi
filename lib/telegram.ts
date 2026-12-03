import "server-only";
import { redis } from "./store";
import { todayRome } from "./history";

/**
 * Bot Telegram per gli avvisi sulle spese. Il token viene da @BotFather (TELEGRAM_BOT_TOKEN); la chat si
 * collega dalla pagina Avvisi con un link "/start <codice>" (salvata in Redis) oppure con TELEGRAM_CHAT_ID.
 */

const CHAT = "saldi:tg:chat";
const CODE = "saldi:tg:code";
/** Giorno di attivazione: le spese di prima non si comunicano (niente raffica al primo collegamento). */
export const SINCE = "saldi:tg:since";

const token = () => process.env.TELEGRAM_BOT_TOKEN?.trim() || null;
export const telegramConfigured = () => !!token();

type TgResponse<T> = { ok: boolean; result?: T; description?: string };

async function api<T>(method: string, body: Record<string, unknown> = {}): Promise<T> {
  const t = token();
  if (!t) throw new Error("TELEGRAM_BOT_TOKEN non impostata");
  const res = await fetch(`https://api.telegram.org/bot${t}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
    cache: "no-store",
  });
  const data = (await res.json().catch(() => ({ ok: false, description: `HTTP ${res.status}` }))) as TgResponse<T>;
  if (!data.ok) throw new Error(`Telegram: ${data.description ?? `HTTP ${res.status}`}`);
  return data.result as T;
}

export async function telegramChat(): Promise<string | null> {
  const env = process.env.TELEGRAM_CHAT_ID?.trim();
  if (env) return env;
  return (await redis()?.get<string | number>(CHAT))?.toString() ?? null;
}

/** Invia un messaggio HTML alla chat collegata. false se il bot o la chat non sono configurati. */
export async function sendTelegram(html: string): Promise<boolean> {
  if (!token()) return false;
  const chat = await telegramChat();
  if (!chat) return false;
  await api("sendMessage", { chat_id: chat, text: html, parse_mode: "HTML", link_preview_options: { is_disabled: true } });
  return true;
}

async function markSince(): Promise<void> {
  await redis()?.set(SINCE, todayRome(), { nx: true });
}

/** Primo passo del collegamento: un codice valido 15 minuti e il link che apre il bot con "/start <codice>". */
export async function startLink(): Promise<{ url: string; bot: string }> {
  const r = redis();
  if (!r) throw new Error("Storage non configurato");
  const me = await api<{ username: string }>("getMe");
  const code = crypto.randomUUID().replace(/-/g, "").slice(0, 12);
  await r.set(CODE, code, { ex: 900 });
  return { url: `https://t.me/${me.username}?start=${code}`, bot: me.username };
}

type Update = { update_id: number; message?: { text?: string; chat: { id: number; type: string; first_name?: string } } };

/** Secondo passo: cerca tra i messaggi ricevuti dal bot "/start <codice>" e salva quella chat. */
export async function confirmLink(): Promise<{ linked: boolean; name?: string }> {
  const r = redis();
  if (!r) throw new Error("Storage non configurato");
  const code = await r.get<string>(CODE);
  if (!code) return { linked: false };
  const updates = await api<Update[]>("getUpdates", { allowed_updates: ["message"], timeout: 0 });
  const hit = updates.findLast((u) => u.message?.chat.type === "private" && u.message.text?.trim() === `/start ${code}`);
  // Segna come letti i messaggi visti, così la coda del bot non cresce
  if (updates.length) await api("getUpdates", { offset: updates[updates.length - 1].update_id + 1, timeout: 0 }).catch(() => undefined);
  if (!hit?.message) return { linked: false };
  await r.set(CHAT, String(hit.message.chat.id));
  await r.del(CODE);
  await markSince();
  await sendTelegram("✅ Collegato a <b>Saldi</b>: da ora ti scrivo qui ogni spesa nuova, con importo, posto e categoria.");
  return { linked: true, name: hit.message.chat.first_name };
}

export async function unlinkTelegram(): Promise<void> {
  await redis()?.del(CHAT, SINCE);
}

export type TelegramStatus = { configured: boolean; linked: boolean; fromEnv: boolean };

export async function telegramStatus(): Promise<TelegramStatus> {
  const fromEnv = !!process.env.TELEGRAM_CHAT_ID?.trim();
  return { configured: telegramConfigured(), linked: telegramConfigured() && !!(await telegramChat().catch(() => null)), fromEnv };
}

/** Il giorno da cui comunicare le spese; con TELEGRAM_CHAT_ID (senza collegamento dalla pagina) è il primo controllo. */
export async function notifySince(): Promise<string> {
  await markSince();
  return (await redis()?.get<string>(SINCE)) ?? todayRome();
}
