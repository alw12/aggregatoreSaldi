import "server-only";
import { redis } from "./store";
import type { Overview } from "./overview";
import { todayRome } from "./history";
import { noSpend, noSpendMessage } from "./no-spend";
import { sendTelegram, telegramChat, telegramConfigured } from "./telegram";
import { BACK } from "./bot-commands";

/** La sera: se oggi non hai speso (e sono almeno 2 giorni di fila), un messaggio su Telegram, una volta. */
export async function sendNoSpendEvening(o: Overview, now = new Date()): Promise<boolean> {
  const r = redis();
  if (!r || !o.moves.length || !telegramConfigured() || !(await telegramChat())) return false;
  const today = todayRome(now);
  const cat = { installments: o.debts.flatMap((d) => (d.installment ? [d.installment] : [])), rules: o.catRules };
  const text = noSpendMessage(noSpend(o.moves, today, cat));
  if (!text) return false;
  const key = `saldi:tg:nospend:${today}`;
  if (!(await r.set(key, 1, { nx: true, ex: 3 * 86_400 }))) return false;
  try {
    if (await sendTelegram(text, [[{ text: "🎯 Budget", data: "c:budget" }, ...BACK]])) return true;
  } catch {
    // si riprova al prossimo job
  }
  await r.del(key).catch(() => undefined);
  return false;
}
