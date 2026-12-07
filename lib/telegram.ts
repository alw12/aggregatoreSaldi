import "server-only";
import { redis } from "./store";
import { todayRome } from "./history";
import { COMMANDS, type Button } from "./bot-commands";

/**
 * Bot Telegram per gli avvisi sulle spese e i comandi. Il token viene da @BotFather (TELEGRAM_BOT_TOKEN); la
 * chat si collega dalla pagina Avvisi con un link "/start <codice>" (salvata in Redis) oppure con
 * TELEGRAM_CHAT_ID. I comandi arrivano dal webhook /api/telegram/webhook, attivato dalla pagina Avvisi.
 */

const CHAT = "saldi:tg:chat";
const CODE = "saldi:tg:code";
const HOOK = "saldi:tg:hook";
/** Giorno di attivazione: le spese di prima non si comunicano (niente raffica al primo collegamento). */
export const SINCE = "saldi:tg:since";

const token = () => process.env.TELEGRAM_BOT_TOKEN?.trim() || null;
export const telegramConfigured = () => !!token();

type TgResponse<T> = { ok: boolean; result?: T; description?: string; error_code?: number };

export class TelegramError extends Error {
  constructor(message: string, readonly code?: number) {
    super(message);
  }
}

export async function tgApi<T>(method: string, body: Record<string, unknown> = {}): Promise<T> {
  const t = token();
  if (!t) throw new TelegramError("TELEGRAM_BOT_TOKEN non impostata");
  const res = await fetch(`https://api.telegram.org/bot${t}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
    cache: "no-store",
  });
  const data = (await res.json().catch(() => ({ ok: false, description: `HTTP ${res.status}` }))) as TgResponse<T>;
  if (!data.ok) throw new TelegramError(`Telegram: ${data.description ?? `HTTP ${res.status}`}`, data.error_code ?? res.status);
  return data.result as T;
}

export async function telegramChat(): Promise<string | null> {
  const env = process.env.TELEGRAM_CHAT_ID?.trim();
  if (env) return env;
  return (await redis()?.get<string | number>(CHAT))?.toString() ?? null;
}

/** Tastiera sotto il messaggio nel formato di Telegram. */
export const keyboard = (buttons?: Button[][]) =>
  buttons?.length ? { inline_keyboard: buttons.map((row) => row.map((b) => (b.url ? { text: b.text, url: b.url } : { text: b.text, callback_data: b.data ?? "c:menu" }))) } : undefined;

/** Testo oltre il limite di Telegram (4096 caratteri): si taglia all'ultima riga intera. */
const fit = (html: string) => (html.length <= 4000 ? html : `${html.slice(0, html.lastIndexOf("\n", 3900))}\n…`);

/** Invia un messaggio HTML alla chat collegata (o a `chat`). false se il bot o la chat non sono configurati. */
export async function sendTelegram(html: string, buttons?: Button[][], chat?: string): Promise<boolean> {
  if (!token()) return false;
  const to = chat ?? (await telegramChat());
  if (!to) return false;
  await tgApi("sendMessage", { chat_id: to, text: fit(html), parse_mode: "HTML", link_preview_options: { is_disabled: true }, reply_markup: keyboard(buttons) });
  return true;
}

async function markSince(): Promise<void> {
  await redis()?.set(SINCE, todayRome(), { nx: true });
}

/** Segreto che Telegram rimanda in ogni chiamata al webhook: derivato dal token del bot e da AUTH_SECRET. */
export async function webhookSecret(): Promise<string | null> {
  const t = token();
  if (!t) return null;
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`saldi-tg-webhook|${t}|${process.env.AUTH_SECRET ?? ""}`));
  return Buffer.from(d).toString("hex");
}

/** Attiva i comandi: webhook verso questo sito, menu dei comandi e pulsante Menu nella chat. */
export async function setupBot(origin: string): Promise<void> {
  const url = `${origin}/api/telegram/webhook`;
  if (!url.startsWith("https://")) throw new Error("I comandi funzionano solo con il sito in https (su Vercel), non in locale");
  await tgApi("setWebhook", { url, secret_token: await webhookSecret(), allowed_updates: ["message", "callback_query"], drop_pending_updates: true });
  await tgApi("setMyCommands", { commands: COMMANDS.map(([command, description]) => ({ command, description })), language_code: "" });
  await tgApi("setChatMenuButton", { menu_button: { type: "commands" } });
  await redis()?.set(HOOK, url);
}

/**
 * Indirizzo pubblico del sito, per i pulsanti che aprono una pagina: quello del webhook dei comandi,
 * altrimenti SALDI_URL o il dominio di produzione di Vercel. null se non è in https (Telegram li rifiuta).
 */
export async function siteUrl(): Promise<string | null> {
  const hook = await redis()?.get<string>(HOOK).catch(() => null);
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  const url = hook?.replace(/\/api\/telegram\/webhook$/, "") || process.env.SALDI_URL?.trim() || (vercel ? `https://${vercel}` : "");
  return url.startsWith("https://") ? url.replace(/\/+$/, "") : null;
}

/** Primo passo del collegamento: un codice valido 15 minuti e il link che apre il bot con "/start <codice>". */
export async function startLink(): Promise<{ url: string; bot: string }> {
  const r = redis();
  if (!r) throw new Error("Storage non configurato");
  const me = await tgApi<{ username: string }>("getMe");
  const code = crypto.randomUUID().replace(/-/g, "").slice(0, 12);
  await r.set(CODE, code, { ex: 900 });
  return { url: `https://t.me/${me.username}?start=${code}`, bot: me.username };
}

/** Salva la chat che ha mandato il codice giusto. Usato dal webhook e dalla lettura dei messaggi. */
export async function linkChat(chatId: string, text: string): Promise<boolean> {
  const r = redis();
  if (!r) return false;
  const code = await r.get<string>(CODE);
  if (!code || text.trim() !== `/start ${code}`) return false;
  await r.set(CHAT, chatId);
  await r.del(CODE);
  await markSince();
  await sendTelegram("✅ Collegato a <b>Saldi</b>: da ora ti scrivo qui ogni spesa nuova, con importo, posto e categoria. Tocca ☰ o scrivi /menu per vedere i tuoi conti.", undefined, chatId);
  return true;
}

type Update = { update_id: number; message?: { text?: string; chat: { id: number; type: string } } };

/**
 * Secondo passo: la chat è collegata? Con il webhook attivo lo fa il webhook; senza, si leggono i messaggi
 * ricevuti dal bot cercando "/start <codice>".
 */
export async function confirmLink(): Promise<{ linked: boolean }> {
  if (await telegramChat()) return { linked: true };
  let updates: Update[];
  try {
    updates = await tgApi<Update[]>("getUpdates", { allowed_updates: ["message"], timeout: 0 });
  } catch (e) {
    // 409: c'è un webhook, i messaggi arrivano lì
    if (e instanceof TelegramError && e.code === 409) return { linked: false };
    throw e;
  }
  // Segna come letti i messaggi visti, così la coda del bot non cresce
  if (updates.length) await tgApi("getUpdates", { offset: updates[updates.length - 1].update_id + 1, timeout: 0 }).catch(() => undefined);
  for (const u of updates.toReversed()) {
    const msg = u.message;
    if (msg?.chat.type === "private" && msg.text && (await linkChat(String(msg.chat.id), msg.text))) return { linked: true };
  }
  return { linked: false };
}

export async function unlinkTelegram(): Promise<void> {
  await tgApi("deleteWebhook", {}).catch(() => undefined);
  await redis()?.del(CHAT, SINCE, HOOK);
}

export type TelegramStatus = { configured: boolean; linked: boolean; fromEnv: boolean; commands: boolean };

export async function telegramStatus(origin?: string): Promise<TelegramStatus> {
  const fromEnv = !!process.env.TELEGRAM_CHAT_ID?.trim();
  const configured = telegramConfigured();
  const [chat, hook] = configured ? await Promise.all([telegramChat().catch(() => null), redis()?.get<string>(HOOK).catch(() => null)]) : [null, null];
  return { configured, linked: !!chat, fromEnv, commands: !!hook && (!origin || hook === `${origin}/api/telegram/webhook`) };
}

/** Il giorno da cui comunicare le spese; con TELEGRAM_CHAT_ID (senza collegamento dalla pagina) è il primo controllo. */
export async function notifySince(): Promise<string> {
  await markSince();
  return (await redis()?.get<string>(SINCE)) ?? todayRome();
}
