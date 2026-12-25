import "server-only";
import { affordability, affordReason, VERDICT_TITLE, type Affordability, type Purchase } from "./afford";
import { catOptsOf, CATEGORIES, categorize, type CategoryKey } from "./categories";
import { spentThisMonth } from "./budget";
import { averageMonth, monthlyFlows } from "./flows";
import { loadForecast } from "./forecast-store";
import { goalCurrent, listGoals } from "./goal-store";
import type { Overview } from "./overview";
import { periodOf } from "./period";
import { guessCategory } from "./suggest-category";
import { escapeHtml as h } from "./spend-notify";
import { BACK } from "./bot-commands";
import type { Reply } from "./bot-replies";
import { overviewPeriod } from "./pay-period";

export type AffordResult = { result: Affordability; category: CategoryKey; accountName: string };

/** La categoria di una cosa da comprare, dal nome ("scarpe" → Shopping). */
export function purchaseCategory(name: string, o: Overview): CategoryKey {
  const m = { id: "", date: "", account: "", party: name, amount: -1, currency: "EUR", kind: "out" as const };
  const c = categorize(m, catOptsOf(o));
  return c === "altro" ? (guessCategory(m)?.category ?? "altro") : c;
}

/** "Posso permettermelo?" con i dati di oggi: il conto e la soglia sono quelli scelti in Saldo previsto. */
export async function checkPurchase(purchase: Purchase, o: Overview, today: string, chosen?: CategoryKey): Promise<AffordResult> {
  const [view, goals] = await Promise.all([loadForecast(o, today), listGoals().catch(() => [])]);
  const category = chosen ?? purchaseCategory(purchase.name, o);
  const per = overviewPeriod(o);
  const limit = o.budget.limits[category];
  const result = affordability({
    purchase,
    today,
    forecast: view.forecast,
    threshold: view.settings.threshold,
    budget: limit ? { label: CATEGORIES[category].label, limit, spent: spentThisMonth(o.moves, today, catOptsOf(o), per).get(category) ?? 0 } : null,
    goals: goals.flatMap((goal) => {
      const current = goalCurrent(goal, o);
      return current === null ? [] : [{ goal, current }];
    }),
    avgSaved: averageMonth(monthlyFlows(o.moves, per), periodOf(today, per), true)?.saved ?? null,
  });
  return { result, category, accountName: view.accountName };
}

/** La stessa risposta per Telegram. */
export function affordReply(p: Purchase, r: AffordResult, site: string | null): Reply {
  const a = r.result;
  const eur = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: "always" }).format(n);
  const lines = [`<b>${VERDICT_TITLE[a.verdict]}</b>`, `${h(p.name)}, ${eur(p.price)}${p.months > 1 ? ` in ${p.months} rate da ${eur(a.first)}` : ""}`, "", h(affordReason(a))];
  if (a.budget) lines.push(`${h(a.budget.label)}: ${eur(a.budget.after)} su ${eur(a.budget.limit)} questo mese.`);
  const late = a.goals.filter((g) => g.delayMonths);
  if (late.length) lines.push("", "Se togli i soldi dagli obiettivi:", ...late.map((g) => `• ${h(g.name)}: ${g.delayMonths} ${g.delayMonths === 1 ? "mese" : "mesi"} più tardi`));
  const q = new URLSearchParams({ cosa: p.name, prezzo: String(p.price).replace(".", ","), rate: String(p.months) });
  return { text: lines.join("\n"), buttons: [...(site ? [[{ text: "Vedi giorno per giorno", url: `${site}/posso?${q}` }]] : []), BACK] };
}
