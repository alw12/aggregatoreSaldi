import "server-only";
import { redis } from "./store";
import { valueBond, type Bond, type BondView } from "./bond-value";

export { valueBond, type Bond, type BondView };

const KEY = "saldi:bonds";

export async function listBonds(): Promise<Bond[]> {
  const r = redis();
  if (!r) return [];
  const data = await r.hgetall<Record<string, Bond>>(KEY);
  return Object.values(data ?? {}).sort((a, b) => a.subscribedAt.localeCompare(b.subscribedAt));
}

export async function getBond(id: string): Promise<Bond | null> {
  const r = redis();
  if (!r) return null;
  return (await r.hget<Bond>(KEY, id)) ?? null;
}

export async function saveBond(b: Bond): Promise<void> {
  const r = redis();
  if (!r) throw new Error("Storage non configurato");
  await r.hset(KEY, { [b.id]: b });
}

export async function removeBond(id: string): Promise<void> {
  const r = redis();
  if (!r) return;
  await r.hdel(KEY, id);
}

export async function loadBonds(): Promise<BondView[]> {
  const now = new Date();
  return (await listBonds()).map((b) => valueBond(b, now));
}
