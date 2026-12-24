import "server-only";
import { kv } from "./store";
import type { Movement } from "./flows";
import { listGoals } from "./goal-store";
import { analysisMoves } from "./analysis-store";
import { payPeriod } from "./pay-period";
import { addMonths, CALENDAR, periodOf } from "./period";
import { monthReport, reportMonths } from "./report";
import { getBudget } from "./budget-store";
import { todayRome } from "./history";
import { newSalaries, previousSalary, salaryKey, salaryMessage, savePlan, type ClosedMonth } from "./salary";
import { notifySince, sendTelegram, siteUrl, telegramChat, telegramConfigured } from "./telegram";
import { BACK, type Button } from "./bot-commands";

const KEY = (m: Movement) => `saldi:tg:salary:${salaryKey(m)}`;

/**
 * Dopo ogni lettura dei movimenti dalla banca: se è appena arrivato lo stipendio, un messaggio su Telegram
 * con quanto mettere da parte. Prenotazione con SET NX (niente doppioni da due letture insieme); se Telegram
 * non risponde si toglie e ci si riprova alla lettura dopo. Restituisce quanti messaggi sono partiti.
 */
export async function notifySalary(moves: Movement[]): Promise<number> {
  const r = kv();
  if (!r || !telegramConfigured() || !(await telegramChat())) return 0;
  const today = todayRome();
  const found = newSalaries(moves, await notifySince(), today);
  if (!found.length) return 0;
  const [goals, budget, site] = await Promise.all([listGoals().catch(() => []), getBudget().catch(() => null), siteUrl()]);
  // Il mese che si chiude con questo stipendio, se il mese dei conti segue lo stipendio e i suoi movimenti ci sono tutti
  const closedMonth = async (): Promise<ClosedMonth | null> => {
    const p = budget ? payPeriod(budget, moves) : CALENDAR;
    if (p.start <= 1) return null;
    const adjusted = await analysisMoves(moves);
    const month = addMonths(periodOf(today, p), -1);
    if (!reportMonths(adjusted, today, p).includes(month)) return null;
    const r = monthReport(adjusted, month, today, {}, null, p);
    return { month, income: r.totals.income, spending: r.totals.spending, saved: r.totals.saved, prevSaved: r.prev?.saved ?? null };
  };
  const closed = await closedMonth().catch(() => null);
  let sent = 0;
  for (const m of found) {
    if (!(await r.set(KEY(m), today, { nx: true, ex: 70 * 86_400 }))) continue;
    const plan = savePlan(m.amount, goals, budget?.goal ?? null, today);
    const buttons: Button[][] = [
      site ? [{ text: "Apri gli obiettivi", url: `${site}/obiettivi` }] : [{ text: "Assistente budget", data: "c:assistente" }],
      [{ text: "Mese", data: "c:mese" }, ...BACK],
    ];
    try {
      if (await sendTelegram(salaryMessage(m, plan, previousSalary(m, moves), closed), buttons)) sent++;
      else await r.del(KEY(m));
    } catch {
      await r.del(KEY(m)).catch(() => undefined);
    }
  }
  return sent;
}
