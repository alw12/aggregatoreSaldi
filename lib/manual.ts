import "server-only";
import { cache } from "react";
import { kv } from "./store";

/**
 * Saldi inseriti a mano:
 * - override sui conti PSD2 (sostituisce il saldo della banca finché non lo si rimuove o la banca non lo raggiunge);
 * - conti manuali, per ciò che non passa da Enable Banking (contanti, banche non supportate).
 */
export type BalanceOverride = {
  amount: number;
  updatedAt: string;
  /** Quando la banca ha detto la stessa cifra: da lì vale di nuovo la banca (in-transit.ts). */
  matchedAt?: string;
};

export type ManualAccount = {
  id: string;
  name: string;
  currency: string;
  amount: number;
  updatedAt: string;
  /** Quando hai scritto tu il saldo intero: i prelievi fino a quel giorno ci sono già dentro (withdrawals.ts). */
  countedAt?: string;
};

const OVERRIDES_KEY = "saldi:overrides";
const ACCOUNTS_KEY = "saldi:manual-accounts";

export const listOverrides = cache(async function listOverrides(): Promise<Record<string, BalanceOverride>> {
  const r = kv();
  if (!r) return {};
  return (await r.hgetall<Record<string, BalanceOverride>>(OVERRIDES_KEY)) ?? {};
});

export async function setOverride(uid: string, amount: number): Promise<void> {
  const r = kv();
  if (!r) throw new Error("Storage non configurato");
  await r.hset(OVERRIDES_KEY, { [uid]: { amount, updatedAt: new Date().toISOString() } satisfies BalanceOverride });
}

/** La banca ha raggiunto il saldo scritto a mano: non serve più, ma resta scritto quando l'avevi messo. */
export async function matchOverride(uid: string, o: BalanceOverride): Promise<void> {
  await kv()?.hset(OVERRIDES_KEY, { [uid]: { ...o, matchedAt: new Date().toISOString() } satisfies BalanceOverride });
}

export async function clearOverride(uid: string): Promise<void> {
  const r = kv();
  if (!r) return;
  await r.hdel(OVERRIDES_KEY, uid);
}

export const listManualAccounts = cache(async function listManualAccounts(): Promise<ManualAccount[]> {
  const r = kv();
  if (!r) return [];
  const data = await r.hgetall<Record<string, ManualAccount>>(ACCOUNTS_KEY);
  return Object.values(data ?? {}).sort((a, b) => a.name.localeCompare(b.name));
});

export async function getManualAccount(id: string): Promise<ManualAccount | null> {
  const r = kv();
  if (!r) return null;
  return (await r.hget<ManualAccount>(ACCOUNTS_KEY, id)) ?? null;
}

export async function saveManualAccount(a: ManualAccount): Promise<void> {
  const r = kv();
  if (!r) throw new Error("Storage non configurato");
  await r.hset(ACCOUNTS_KEY, { [a.id]: a });
}

export async function removeManualAccount(id: string): Promise<void> {
  const r = kv();
  if (!r) return;
  await r.hdel(ACCOUNTS_KEY, id);
}
