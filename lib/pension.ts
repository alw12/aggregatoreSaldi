import "server-only";
import { redis } from "./store";
import type { PensionFund, PublicPension } from "./pension-calc";

export type { PensionFund, PublicPension } from "./pension-calc";

const FUNDS_KEY = "saldi:pension-funds";
const PUBLIC_KEY = "saldi:pension-public";

export async function listPensionFunds(): Promise<PensionFund[]> {
  const r = redis();
  if (!r) return [];
  const data = await r.hgetall<Record<string, PensionFund>>(FUNDS_KEY);
  return Object.values(data ?? {}).sort((a, b) => b.value - a.value);
}

export async function getPensionFund(id: string): Promise<PensionFund | null> {
  const r = redis();
  if (!r) return null;
  return (await r.hget<PensionFund>(FUNDS_KEY, id)) ?? null;
}

export async function savePensionFund(f: PensionFund): Promise<void> {
  const r = redis();
  if (!r) throw new Error("Storage non configurato");
  await r.hset(FUNDS_KEY, { [f.id]: f });
}

export async function removePensionFund(id: string): Promise<void> {
  const r = redis();
  if (!r) return;
  await r.hdel(FUNDS_KEY, id);
}

export async function getPublicPension(): Promise<PublicPension | null> {
  const r = redis();
  if (!r) return null;
  return (await r.get<PublicPension>(PUBLIC_KEY)) ?? null;
}

export async function savePublicPension(p: PublicPension): Promise<void> {
  const r = redis();
  if (!r) throw new Error("Storage non configurato");
  await r.set(PUBLIC_KEY, p);
}

export async function removePublicPension(): Promise<void> {
  const r = redis();
  if (!r) return;
  await r.del(PUBLIC_KEY);
}
