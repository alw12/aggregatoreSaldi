import "server-only";
import { kv } from "./store";
import type { Movement } from "./flows";
import { getManualAccount, saveManualAccount } from "./manual";
import { cashToAdd, dueWithdrawals, type AtmSettings } from "./withdrawals";
import { todayRome } from "./history";

const KEY = "saldi:atm";
const DONE = "saldi:atm:done";
const LOCK = "saldi:atm:lock";

/** Un prelievo già sommato (o saltato, `added` = 0, perché avevi contato i contanti dopo). */
export type DoneWithdrawal = { day: string; amount: number; added: number };

export async function getAtm(): Promise<AtmSettings | null> {
  const s = await kv()?.get<AtmSettings>(KEY).catch(() => null);
  return s?.account && s.since ? s : null;
}

/** null = spento: i prelievi tornano a contare come spese, il saldo dei contanti resta com'è. */
export async function saveAtm(s: AtmSettings | null): Promise<void> {
  const r = kv();
  if (!r) throw new Error("Storage non configurato");
  if (s) await r.set(KEY, s);
  else await r.del(KEY);
}

export async function lastWithdrawals(n: number): Promise<DoneWithdrawal[]> {
  const all = (await kv()?.hgetall<Record<string, DoneWithdrawal>>(DONE).catch(() => null)) ?? {};
  return Object.values(all).sort((a, b) => b.day.localeCompare(a.day)).slice(0, n);
}

/** Aggiunge ai contanti i prelievi nuovi, ognuno una volta sola. Restituisce quanto ha aggiunto. */
export async function applyWithdrawals(moves: Movement[], cfg: AtmSettings | null): Promise<number> {
  const r = kv();
  if (!r || !cfg || !moves.some((m) => m.cash)) return 0;
  const done = (await r.hgetall<Record<string, DoneWithdrawal>>(DONE)) ?? {};
  if (!dueWithdrawals(moves, cfg, done).length) return 0;
  if (!(await r.set(LOCK, "1", { nx: true, ex: 15 }))) return 0;
  try {
    // Con il lucchetto si rilegge: un'altra pagina può averli appena aggiunti
    const due = dueWithdrawals(moves, cfg, (await r.hgetall<Record<string, DoneWithdrawal>>(DONE)) ?? {});
    const acc = await getManualAccount(cfg.account);
    if (!due.length || !acc || acc.currency !== "EUR") return 0;
    const counted = acc.countedAt ? todayRome(new Date(acc.countedAt)) : null;
    const add = cashToAdd(due, counted);
    // Prima il segno, poi il saldo: se qualcosa si ferma a metà manca un prelievo, non ne compaiono due
    await r.hset(DONE, Object.fromEntries(due.map((d) => [d.key, { day: d.day, amount: d.amount, added: cashToAdd([d], counted) } satisfies DoneWithdrawal])));
    if (add) await saveManualAccount({ ...acc, amount: Math.round((acc.amount + add) * 100) / 100, updatedAt: new Date().toISOString() });
    return add;
  } finally {
    await r.del(LOCK);
  }
}
