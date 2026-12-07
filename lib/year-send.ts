import "server-only";
import { redis } from "./store";
import type { Overview } from "./overview";
import { todayRome } from "./history";
import { yearMessage, yearReview } from "./year-review";
import { sendTelegram, siteUrl, telegramChat, telegramConfigured } from "./telegram";
import { sendToAll } from "./push";
import { BACK, type Button } from "./bot-commands";

const KEY = (year: string) => `saldi:year:sent:${year}`;

/**
 * Il 31 dicembre (al job della sera): il riepilogo dell'anno su Telegram e come notifica, una volta sola.
 * Restituisce l'anno se è partito adesso.
 */
export async function sendYearReview(o: Overview, now = new Date()): Promise<string | null> {
  const r = redis();
  const today = todayRome(now);
  if (!r || !today.endsWith("-12-31")) return null;
  const year = today.slice(0, 4);
  const cat = { installments: o.debts.flatMap((d) => (d.installment ? [d.installment] : [])), rules: o.catRules };
  const review = yearReview(o.moves, year, today, cat, o.days);
  if (!review) return null;
  if (!(await r.set(KEY(year), now.toISOString(), { nx: true, ex: 40 * 86_400 }))) return null;
  let sent = false;
  try {
    if (telegramConfigured() && (await telegramChat())) {
      const site = await siteUrl();
      const buttons: Button[][] = [site ? [{ text: "🎆 Apri il riepilogo", url: `${site}/anno?anno=${year}` }] : [], BACK].filter((row) => row.length);
      sent = await sendTelegram(yearMessage({ ...review, partial: false }), buttons);
    }
    const t = review.totals;
    const pushed = await sendToAll({
      title: `Il tuo ${year}`,
      body: `Entrate ${Math.round(t.income)} €, uscite ${Math.round(t.spending)} €, ${t.saved >= 0 ? "messi da parte" : "in rosso di"} ${Math.round(Math.abs(t.saved))} €.`,
      url: `/anno?anno=${year}`,
      tag: "saldi-anno",
    }).catch(() => 0);
    sent ||= pushed > 0;
  } catch {
    sent = false;
  }
  if (!sent) {
    await r.del(KEY(year)).catch(() => undefined);
    return null;
  }
  return year;
}
