import "server-only";
import { loadOverview } from "./overview";
import { todayRome } from "./history";
import { menuReply, helpReply, replyFor, type Reply } from "./bot-replies";
import { linkChat, sendTelegram, telegramChat, tgApi } from "./telegram";
import { botAction } from "./bot-actions";

/** Come i comandi del connettore di Claude: solo i dati già salvati, mai una lettura dalle banche. */
const NO_PSU = { "Psu-Ip-Address": "127.0.0.1" };

type Chat = { id: number; type: string };
export type TgUpdate = {
  update_id: number;
  message?: { text?: string; chat: Chat };
  callback_query?: { id: string; data?: string; message?: { chat: Chat } };
};

/** Comandi che non hanno bisogno dei dati: rispondono subito. */
function quickReply(input: string): Reply | null {
  const cmd = input.trim().replace(/^c:/, "/").match(/^\/(\w+)/)?.[1]?.toLowerCase();
  if (cmd === "start" || cmd === "menu") return menuReply();
  if (cmd === "aiuto" || cmd === "help") return helpReply();
  return null;
}

async function answer(chat: string, input: string): Promise<void> {
  let reply = quickReply(input);
  if (!reply) {
    await tgApi("sendChatAction", { chat_id: chat, action: "typing" }).catch(() => undefined);
    const o = await loadOverview(NO_PSU, { cacheOnly: true });
    const today = todayRome();
    // Prima i comandi che cambiano qualcosa (etichette, categorie, viaggio…), poi quelli che mostrano i dati
    reply = (await botAction(input, o, today)) ?? replyFor(input, o, today);
  }
  await sendTelegram(reply.text, reply.buttons, chat);
}

/**
 * Un aggiornamento dal webhook: risponde solo alla chat collegata. Da altre chat accetta soltanto
 * "/start <codice>" del collegamento avviato dalla pagina Avvisi; il resto si ignora in silenzio.
 */
export async function handleUpdate(u: TgUpdate): Promise<void> {
  const linked = await telegramChat();
  if (u.callback_query) {
    const cq = u.callback_query;
    await tgApi("answerCallbackQuery", { callback_query_id: cq.id }).catch(() => undefined);
    const chat = cq.message?.chat.id;
    if (!linked || String(chat) !== linked || !cq.data) return;
    await reply(linked, cq.data);
    return;
  }
  const msg = u.message;
  if (!msg?.text || msg.chat.type !== "private") return;
  const chat = String(msg.chat.id);
  if (chat !== linked) {
    if (msg.text.startsWith("/start ")) await linkChat(chat, msg.text);
    return;
  }
  await reply(chat, msg.text);
}

async function reply(chat: string, input: string): Promise<void> {
  try {
    await answer(chat, input);
  } catch (e) {
    await sendTelegram(`Non riesco a rispondere adesso: ${(e instanceof Error ? e.message : String(e)).slice(0, 200).replace(/[<>&]/g, "")}`, undefined, chat).catch(() => undefined);
  }
}
