import "server-only";
import { cache } from "react";
import { kv } from "./store";
import { cleanPref, type AccountPref, type AccountPrefs } from "./accounts";

/** Nome, ordine, soglia e "nascosto" di ogni conto; il campo è l'IBAN (prefKey) o "m:<id>" per i conti manuali. */
const KEY = "saldi:account-prefs";

export const listAccountPrefs = cache(async function listAccountPrefs(): Promise<AccountPrefs> {
  return (await kv()?.hgetall<AccountPrefs>(KEY)) ?? {};
});

/** Salva più conti insieme; una preferenza rimasta vuota si toglie. */
export async function saveAccountPrefs(prefs: AccountPrefs): Promise<void> {
  const r = kv();
  if (!r) throw new Error("Storage non configurato");
  const set: Record<string, AccountPref> = {};
  const gone: string[] = [];
  for (const [key, p] of Object.entries(prefs)) {
    const clean = cleanPref(p);
    if (clean) set[key] = clean;
    else gone.push(key);
  }
  if (Object.keys(set).length) await r.hset(KEY, set);
  if (gone.length) await r.hdel(KEY, ...gone);
}
