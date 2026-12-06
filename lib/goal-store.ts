import "server-only";
import { redis } from "./store";
import type { Goal } from "./goals";
import type { Overview } from "./overview";

export type { Goal } from "./goals";

const KEY = "saldi:goals";

export async function listGoals(): Promise<Goal[]> {
  const r = redis();
  if (!r) return [];
  const data = await r.hgetall<Record<string, Goal>>(KEY);
  return Object.values(data ?? {}).sort((a, b) => (a.deadline ?? "9999").localeCompare(b.deadline ?? "9999") || a.name.localeCompare(b.name));
}

export async function getGoal(id: string): Promise<Goal | null> {
  const r = redis();
  if (!r) return null;
  return (await r.hget<Goal>(KEY, id)) ?? null;
}

export async function saveGoal(g: Goal): Promise<void> {
  const r = redis();
  if (!r) throw new Error("Storage non configurato");
  await r.hset(KEY, { [g.id]: g });
}

export async function removeGoal(id: string): Promise<void> {
  const r = redis();
  if (!r) return;
  await r.hdel(KEY, id);
}

/** I conti in EUR a cui si può collegare un obiettivo: id e nome. */
export function goalAccounts(o: Overview): { id: string; name: string; amount: number }[] {
  return [
    ...o.banks.flatMap((b) => b.accounts.filter((a) => a.currency === "EUR" && a.amount !== null).map((a) => ({ id: a.uid, name: `${b.bank}, ${a.label}`, amount: a.amount ?? 0 }))),
    ...o.manual.filter((a) => a.currency === "EUR").map((a) => ({ id: `m:${a.id}`, name: a.name, amount: a.amount })),
  ];
}

/** Il valore di oggi della fonte collegata; null se il conto non c'è più o non è stato letto. */
export function goalCurrent(g: Goal, o: Overview): number | null {
  switch (g.link.kind) {
    case "manual":
      return g.saved;
    case "cash":
      return o.totals.cash;
    case "net":
      return o.totals.net;
    case "account": {
      const id = g.link.id;
      return goalAccounts(o).find((a) => a.id === id)?.amount ?? null;
    }
  }
}
