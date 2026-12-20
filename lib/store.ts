import "server-only";
import { cache } from "react";
import { Redis } from "@upstash/redis";
import { neon } from "@neondatabase/serverless";
import { PostgresKv, type Row } from "./kv-postgres";
import type { Kv } from "./kv-types";

export type StoredAccount = {
  uid: string;
  iban?: string;
  label: string;
  currency: string;
  type: string;
};

export type StoredSession = {
  sessionId: string;
  aspsp: { name: string; country: string };
  validUntil: string;
  createdAt: string;
  accounts: StoredAccount[];
};

const KEY = "saldi:sessions";
export const STATE_COOKIE = "saldi_eb_state";

/** Postgres: le variabili che crea l'integrazione Neon di Vercel (col prefisso SALDI se scelto) o una stringa di connessione. */
export function databaseUrl(): string | null {
  return (
    process.env.SALDI_DATABASE_URL ?? process.env.DATABASE_URL ?? process.env.SALDI_POSTGRES_URL ?? process.env.POSTGRES_URL ?? null
  );
}

/** Il vecchio Upstash Redis, se le sue variabili ci sono ancora: serve solo a copiare i dati su Postgres. */
export function upstash(): Redis | null {
  // Priorità: variabili create dall'integrazione Vercel con prefisso SALDI, poi quelle standard
  const url =
    process.env.SALDI_KV_REST_API_URL ?? process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL;
  const token =
    process.env.SALDI_KV_REST_API_TOKEN ?? process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? new Redis({ url, token }) : null;
}

let pg: { url: string; kv: PostgresKv } | null = null;

/** Postgres via HTTP (driver serverless di Neon): niente connessioni da tenere aperte fra una richiesta e l'altra. */
export function postgres(): PostgresKv | null {
  const url = databaseUrl();
  if (!url) return null;
  if (pg?.url !== url) {
    const sql = neon(url);
    pg = {
      url,
      kv: new PostgresKv({
        query: (s) => sql.query(s.text, s.params) as Promise<Row[]>,
        transaction: (ss) => sql.transaction(ss.map((s) => sql.query(s.text, s.params))) as Promise<Row[][]>,
      }),
    };
  }
  return pg.kv;
}

/**
 * Dove Saldi salva i dati: Postgres se è configurato, altrimenti (fino alla migrazione) Upstash Redis,
 * che risponde agli stessi comandi.
 */
export function kv(): Kv | null {
  return postgres() ?? (upstash() as unknown as Kv | null);
}

export function hasStore(): boolean {
  return kv() !== null;
}

export const listSessions = cache(async function listSessions(): Promise<StoredSession[]> {
  const r = kv();
  if (!r) return [];
  const data = await r.hgetall<Record<string, StoredSession>>(KEY);
  return Object.values(data ?? {}).sort((a, b) => a.aspsp.name.localeCompare(b.aspsp.name));
});

export async function saveSession(s: StoredSession): Promise<void> {
  const r = kv();
  if (!r) throw new Error("Storage non configurato (manca il database Postgres)");
  await r.hset(KEY, { [s.sessionId]: s });
}

export async function removeSession(sessionId: string): Promise<void> {
  const r = kv();
  if (!r) return;
  await r.hdel(KEY, sessionId);
  await r.del(`saldi:bal:${sessionId}`);
}

/**
 * Ultima lettura riuscita dei saldi di ogni banca. Non scade: la dashboard la mostra subito e, se è
 * vecchia, la rilegge dalla banca in background (le banche PSD2 limitano comunque le letture).
 */
export type CachedBalances = { fetchedAt: string; data: Record<string, unknown> };

export async function getCachedBalances(sessionId: string): Promise<CachedBalances | null> {
  const r = kv();
  if (!r) return null;
  return r.get<CachedBalances>(`saldi:bal:${sessionId}`);
}

export async function setCachedBalances(sessionId: string, value: CachedBalances) {
  const r = kv();
  if (!r) return;
  await r.set(`saldi:bal:${sessionId}`, value);
}

const REFRESH_KEY = "saldi:bal:refreshAt";

/** "Aggiorna": le letture salvate prima di adesso vanno rifatte, ma restano come riserva se la banca non risponde. */
export async function requestBalanceRefresh(): Promise<void> {
  await kv()?.set(REFRESH_KEY, new Date().toISOString());
}

export async function balanceRefreshRequestedAt(): Promise<string | null> {
  return (await kv()?.get<string>(REFRESH_KEY)) ?? null;
}

/** Una sola rilettura in background per banca alla volta, anche con più pagine aperte insieme. */
export async function lockBalanceRefresh(sessionId: string): Promise<boolean> {
  const r = kv();
  if (!r) return false;
  return (await r.set(`saldi:bal:lock:${sessionId}`, 1, { nx: true, ex: 60 })) === "OK";
}
