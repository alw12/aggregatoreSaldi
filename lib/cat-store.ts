import "server-only";
import { listSubMarks } from "./extras-store";
import { closedSubs } from "./sub-reminders";
import { cache } from "react";
import { kv } from "./store";
import { isCategory, patternMatches, registerCategories, type CatOpts, type CatRules, type CategoryInfo, type CategoryKey, type PatternRule } from "./categories";
import { partyKey } from "./party";
import type { Debt } from "./debts";
import type { Movement } from "./flows";

const KEY = "saldi:catrules";
const PATTERNS = "saldi:catpatterns";
const CUSTOM = "saldi:catcustom";

/** Categorie personalizzate (chiave "x_…" → nome e colore): registrate in CATEGORIES a ogni lettura. */
export const listCustomCategories = cache(async function listCustomCategories(): Promise<Record<string, CategoryInfo>> {
  const r = kv();
  if (!r) return {};
  const data = (await r.hgetall<Record<string, CategoryInfo>>(CUSTOM).catch(() => null)) ?? {};
  registerCategories(data);
  return data;
});

export async function saveCustomCategory(key: CategoryKey, info: CategoryInfo): Promise<void> {
  const r = kv();
  if (!r) throw new Error("Storage non configurato");
  await r.hset(CUSTOM, { [key]: info });
}

/** Toglie la categoria e le regole che ci portavano: quei movimenti tornano alla categoria automatica. */
export async function removeCustomCategory(key: CategoryKey): Promise<void> {
  const r = kv();
  if (!r) throw new Error("Storage non configurato");
  await r.hdel(CUSTOM, key);
  const rules = (await r.hgetall<Record<string, string>>(KEY)) ?? {};
  const gone = Object.entries(rules).filter(([, v]) => v === key).map(([k]) => k);
  if (gone.length) await r.hdel(KEY, ...gone);
  const patterns = await listPatterns();
  const drop = patterns.filter((p) => p.category === key).map((p) => p.id);
  if (drop.length) await r.hdel(PATTERNS, ...drop);
}

/** Correzioni di categoria fatte dal sito: chiave della controparte → categoria. */
export const listCatRules = cache(async function listCatRules(): Promise<CatRules> {
  const r = kv();
  if (!r) return {};
  await listCustomCategories();
  const data = (await r.hgetall<Record<string, string>>(KEY)) ?? {};
  return Object.fromEntries(Object.entries(data).filter(([, v]) => isCategory(v))) as CatRules;
});

/** Regole con i jolly (Bim*, /nespresso/), dalla più vecchia: vince la prima che corrisponde. */
export const listPatterns = cache(async function listPatterns(): Promise<PatternRule[]> {
  const r = kv();
  if (!r) return [];
  await listCustomCategories();
  const data = (await r.hgetall<Record<string, PatternRule>>(PATTERNS).catch(() => null)) ?? {};
  return Object.values(data)
    .filter((p) => p && isCategory(p.category))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
});

/**
 * Salva una regola. Con `past` vale anche per i movimenti passati e toglie le correzioni a mano delle
 * controparti che corrispondono (altrimenti vincerebbero loro); senza, vale dai movimenti di oggi in poi.
 */
export async function savePattern(rule: PatternRule, past: boolean, moves: Movement[]): Promise<number> {
  const r = kv();
  if (!r) throw new Error("Storage non configurato");
  await r.hset(PATTERNS, { [rule.id]: rule });
  if (!past) return 0;
  const keys = [...new Set(moves.filter((m) => m.amount < 0 && patternMatches(rule, m)).map((m) => partyKey(m.party)))];
  const rules = await r.hgetall<Record<string, string>>(KEY);
  const drop = keys.filter((k) => rules?.[k] && rules[k] !== rule.category);
  if (drop.length) await r.hdel(KEY, ...drop);
  return drop.length;
}

export async function removePattern(id: string): Promise<void> {
  await kv()?.hdel(PATTERNS, id);
}

/** `null` toglie la correzione: torna la categoria automatica. */
export async function setCatRule(key: string, category: CategoryKey | null): Promise<void> {
  const r = kv();
  if (!r) throw new Error("Storage non configurato");
  if (category) await r.hset(KEY, { [key]: category });
  else await r.hdel(KEY, key);
}

/** Opzioni di categorizzazione: rate dei debiti, correzioni a mano e regole con i jolly. */
export async function loadCatOpts(debts: Debt[]): Promise<CatOpts> {
  const [rules, patterns, marks] = await Promise.all([listCatRules().catch(() => ({})), listPatterns().catch(() => []), listSubMarks()]);
  return { installments: debts.flatMap((d) => (d.installment ? [d.installment] : [])), rules, patterns, closed: closedSubs(marks) };
}
