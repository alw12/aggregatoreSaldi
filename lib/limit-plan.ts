/**
 * Tetti di spesa realistici: un tetto molto sotto a quello che spendi davvero viene superato ogni mese e non
 * serve più. Qui si propone un tetto poco sotto la spesa abituale, e ogni mese rispettato un gradino in meno
 * fino a quello che volevi. Sono proposte: si applicano solo se le confermi. Logica pura (limit-plan.test.ts).
 */
import { CATEGORIES, type CategoryKey, type CatOpts } from "./categories";
import type { Movement } from "./flows";
import { addMonths, CALENDAR, periodOf, type PeriodCfg } from "./period";
import { completeMonths, usualByCategory, type BudgetSettings } from "./budget";
import { categorize } from "./categories";

/** Per categoria: il tetto a cui vuoi arrivare e il mese dell'ultimo gradino. */
export type Glide = Partial<Record<CategoryKey, { target: number; since: string }>>;

export type LimitSuggestion = {
  key: CategoryKey;
  label: string;
  color: number;
  usual: number;
  current: number | null;
  proposed: number;
  target: number | null; // dove si vuole arrivare, se più in basso della proposta
  reason: "nuovo" | "troppo-basso" | "scendi";
};

/** Ogni gradino toglie il 10%. */
export const STEP = 0.9;
const round5 = (n: number) => Math.max(5, Math.round(n / 5) * 5);
// Rate, costi della banca e casa non si tagliano da un mese all'altro: niente tetto proposto da zero
const NO_NEW = new Set<CategoryKey>(["rate", "banca", "casa"]);

export function suggestLimits(moves: Movement[], budget: BudgetSettings, today: string, cat: CatOpts = {}, p: PeriodCfg = CALENDAR): LimitSuggestion[] {
  const month = periodOf(today, p);
  if (!completeMonths(moves, month, p).length) return [];
  const usual = usualByCategory(moves, today, cat, p);
  const last = addMonths(month, -1);
  const spentLast = new Map<CategoryKey, number>();
  for (const m of moves) {
    if (m.kind !== "out" || m.currency !== "EUR" || m.oneOff || periodOf(m.date, p) !== last) continue;
    const k = categorize(m, cat);
    spentLast.set(k, (spentLast.get(k) ?? 0) - m.amount);
  }
  const out: LimitSuggestion[] = [];
  for (const key of Object.keys(CATEGORIES) as CategoryKey[]) {
    const u = usual.get(key) ?? 0;
    const current = budget.limits[key] || null;
    const glide = budget.glide?.[key];
    const base = { key, ...CATEGORIES[key], usual: u, current };
    if (current === null) {
      if (u >= 30 && !NO_NEW.has(key)) out.push({ ...base, proposed: round5(u * STEP), target: null, reason: "nuovo" });
      continue;
    }
    if (u > 0 && current < u * 0.85) {
      const proposed = round5(u * STEP);
      if (proposed > current) out.push({ ...base, proposed, target: glide?.target ?? current, reason: "troppo-basso" });
      continue;
    }
    // Un gradino al mese, e solo se il mese scorso il tetto ha retto
    if (glide && glide.target < current && glide.since < month && (spentLast.get(key) ?? 0) <= current) {
      const proposed = Math.max(glide.target, Math.floor((current * STEP) / 5) * 5);
      if (proposed < current) out.push({ ...base, proposed, target: glide.target < proposed ? glide.target : null, reason: "scendi" });
    }
  }
  const order = { "troppo-basso": 0, scendi: 1, nuovo: 2 };
  return out.sort((a, b) => order[a.reason] - order[b.reason] || b.usual - a.usual);
}

/** Applica i tetti confermati, ricordando dove si voleva arrivare. */
export function applyLimits(b: BudgetSettings, chosen: Partial<Record<CategoryKey, number>>, month: string): BudgetSettings {
  const limits = { ...b.limits };
  const glide: Glide = { ...b.glide };
  for (const [k, value] of Object.entries(chosen) as [CategoryKey, number][]) {
    const target = glide[k]?.target ?? limits[k] ?? null;
    if (target !== null && target < value) glide[k] = { target, since: month };
    else delete glide[k];
    limits[k] = value;
  }
  return { ...b, limits, glide };
}

/** Un tetto cambiato a mano è una scelta nuova: il percorso di prima si dimentica. */
export function keepGlide(before: BudgetSettings, limits: BudgetSettings["limits"]): Glide {
  return Object.fromEntries(Object.entries(before.glide ?? {}).filter(([k]) => limits[k as CategoryKey] === before.limits[k as CategoryKey])) as Glide;
}
