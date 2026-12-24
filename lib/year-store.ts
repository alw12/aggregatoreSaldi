import "server-only";
import { catOptsOf } from "./categories";
import { recurringSpending } from "./budget";
import { calendarFor } from "./deadline-store";
import type { Deadline } from "./deadlines";
import { loadForecast } from "./forecast-store";
import { nextSalary } from "./next-pay";
import type { Overview } from "./overview";
import { liquidAccounts, type FundAccount } from "./runway-funds";
import { spendable, yearFund, yearHorizon, yearPlan, type Spendable, type YearFund, type YearPlan } from "./year-plan";

export const fundOf = (o: Overview, manual: Deadline[], today: string): YearFund => yearFund(manual, recurringSpending(o.moves, today, catOptsOf(o)), today);

/** Il conto delle emergenze: quello scelto in Budget o, senza, quello collegato a un obiettivo che si chiama così. */
export function emergencyAccount(o: Overview): FundAccount | null {
  const link = o.goals?.find((g) => /emergenz/i.test(g.name) && g.link.kind === "account")?.link;
  const id = o.budget.runwayAccount ?? (link?.kind === "account" ? link.id : null);
  return id ? (liquidAccounts(o).find((a) => a.id === id) ?? null) : null;
}

/** Null senza movimenti (cache scaduta): senza impegni il numero sarebbe troppo alto. */
export function spendableOf(o: Overview, manual: Deadline[], today: string): Spendable | null {
  if (!o.moves.length) return null;
  return spendable({
    cash: o.totals.cash,
    cards: o.totals.cards,
    emergency: emergencyAccount(o)?.amount ?? null,
    items: calendarFor(o, manual, today, 45),
    fund: fundOf(o, manual, today),
    payDate: nextSalary(o.rawMoves ?? o.moves, today)?.date ?? null,
    today,
  });
}

/** Il piano segue sempre tutta la liquidità; la soglia è quella del Saldo previsto, se anche lui segue tutto. */
export async function loadYearPlan(o: Overview, today: string, threshold: number | null = null): Promise<YearPlan | null> {
  if (!o.moves.length) return null;
  const { forecast } = await loadForecast(o, today, { account: null, threshold: null }, yearHorizon(today));
  return yearPlan(forecast, today, threshold);
}
