import "server-only";
import { redis } from "./store";
import type { Movement } from "./flows";

/**
 * Movimenti scritti a mano (spese in contanti, conti non collegati): stanno insieme a quelli letti dalle
 * banche in `loadMovements`, quindi entrano in categorie, budget, report e medie come tutti gli altri.
 * L'id comincia con "man:" per non confondersi mai con quelli delle banche ("<uid del conto>:<riferimento>").
 */
export type ManualMove = Movement & {
  manual: true;
  createdAt: string;
  /** id del conto manuale il cui saldo è stato cambiato insieme al movimento: si rimette a posto se lo elimini. */
  balanceOf?: string;
};

const KEY = "saldi:manual-moves";
export const MANUAL_PREFIX = "man:";
export const isManualId = (id: string) => id.startsWith(MANUAL_PREFIX);

/** Il movimento come quelli delle banche, senza i campi che servono solo all'archivio. */
export function asMovement(m: ManualMove): Movement {
  const out: Movement & Partial<Pick<ManualMove, "createdAt" | "balanceOf">> = { ...m };
  delete out.createdAt;
  delete out.balanceOf;
  return out;
}

export async function listManualMoves(): Promise<ManualMove[]> {
  const r = redis();
  if (!r) return [];
  const data = await r.hgetall<Record<string, ManualMove>>(KEY);
  return Object.values(data ?? {}).sort((a, b) => b.date.localeCompare(a.date));
}

export async function getManualMove(id: string): Promise<ManualMove | null> {
  const r = redis();
  if (!r || !isManualId(id)) return null;
  return (await r.hget<ManualMove>(KEY, id)) ?? null;
}

export async function saveManualMove(m: ManualMove): Promise<void> {
  const r = redis();
  if (!r) throw new Error("Storage non configurato");
  if (!isManualId(m.id)) throw new Error("Solo i movimenti scritti a mano si salvano qui");
  await r.hset(KEY, { [m.id]: m });
}

export async function removeManualMove(id: string): Promise<void> {
  const r = redis();
  if (!r) return;
  await r.hdel(KEY, id);
}
