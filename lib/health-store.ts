import "server-only";
import { kv } from "./store";
import type { Overview } from "./overview";
import { overviewRunway } from "./runway-funds";
import { averageMonth, monthlyFlows } from "./flows";
import { periodOf } from "./period";
import { debtFigures } from "./loan";
import { payoff } from "./finance";
import { cleanWeights, healthScore, type HealthInput, type HealthKey, type HealthMonth, type HealthScore, type Weights } from "./health";
import { overviewPeriod } from "./pay-period";

const KEY = "saldi:health";
const CFG = "saldi:health:weights";

/** I numeri per il voto, dagli stessi dati della Panoramica. */
export function healthInput(o: Overview, today: string): HealthInput {
  const p = overviewPeriod(o);
  const rw = overviewRunway(o, today, p);
  const avg = averageMonth(monthlyFlows(o.moves, p), periodOf(today, p), true);
  const open = o.debts.filter((d) => d.amount > 0);
  const known = open.map((d) => ({ d, f: debtFigures(d, today, payoff) })).filter((x) => x.f.taeg !== null);
  const weight = (x: (typeof known)[number]) => x.f.capitalLeft ?? x.d.amount;
  const totalW = known.reduce((s, x) => s + weight(x), 0);
  return {
    runwayMonths: rw ? rw.months : null,
    monthlySpending: rw?.monthly ?? avg?.spending ?? null,
    income: avg?.income ?? null,
    savingsRate: avg && avg.income > 0 ? avg.saved / avg.income : null,
    installments: open.reduce((s, d) => s + (d.installment ?? 0), 0),
    debtRate: totalW > 0 ? known.reduce((s, x) => s + x.f.taeg! * weight(x), 0) / totalW : null,
    hasDebts: open.length > 0,
    netWorth: o.totals.net,
    netWorthWithAssets: o.totals.netWithBeni,
    hasPension: o.pensionFunds.some((f) => f.current > 0 || (f.monthly ?? 0) > 0),
  };
}

export async function getWeights(): Promise<Weights> {
  return cleanWeights(await kv()?.get<Record<string, number>>(CFG).catch(() => null));
}

export async function saveWeights(w: Weights): Promise<void> {
  const r = kv();
  if (!r) throw new Error("Storage non configurato");
  await r.set(CFG, w);
}

export async function healthHistory(): Promise<HealthMonth[]> {
  const r = kv();
  if (!r) return [];
  const data = (await r.hgetall<Record<string, HealthMonth>>(KEY).catch(() => null)) ?? {};
  return Object.values(data).sort((a, b) => a.month.localeCompare(b.month));
}

/** Il voto di oggi, salvato come voto del mese dei conti in corso (l'ultimo calcolo del mese resta). */
export async function computeAndStoreHealth(o: Overview, today: string): Promise<{ health: HealthScore; input: HealthInput; month: string }> {
  const input = healthInput(o, today);
  const health = healthScore(input, await getWeights());
  const month = periodOf(today, overviewPeriod(o));
  const parts = Object.fromEntries(health.parts.map((p) => [p.key, p.score])) as Record<HealthKey, number>;
  // Solo con dati veri: senza movimenti il voto non dice niente
  if (o.moves.length) await kv()?.hset(KEY, { [month]: { month, score: health.score, parts, at: new Date().toISOString() } satisfies HealthMonth }).catch(() => undefined);
  return { health, input, month };
}
