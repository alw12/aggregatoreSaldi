import "server-only";
import { cache } from "react";
import { kv } from "./store";
import { EMPTY_BUDGET, type BudgetSettings } from "./budget";

const KEY = "saldi:budget";

export const getBudget = cache(async function getBudget(): Promise<BudgetSettings> {
  const r = kv();
  if (!r) return EMPTY_BUDGET;
  const b = await r.get<BudgetSettings>(KEY);
  return b ? { goal: b.goal ?? null, limits: b.limits ?? {}, startDay: b.startDay ?? null, startWeekend: b.startWeekend ?? null, runwayAccount: b.runwayAccount ?? null, micro: b.micro ?? null, glide: b.glide ?? {} } : EMPTY_BUDGET;
});

export async function saveBudget(b: BudgetSettings): Promise<void> {
  const r = kv();
  if (!r) throw new Error("Storage non configurato");
  await r.set(KEY, b);
}
