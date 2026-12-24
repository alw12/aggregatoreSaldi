import "server-only";
import { cache } from "react";
import { Redis } from "@upstash/redis";
import { neon } from "@neondatabase/serverless";
import { PostgresKv, type Row } from "./kv-postgres";
import type { Kv } from "./kv-types";
import { RoutedKv } from "./kv-routed";
import { HotKv, hotPrefix } from "./kv-hot";
import { isHot, isShortLived } from "./kv-routes";
import { EncryptedKv } from "./kv-encrypted";
import { dataKeyFrom, type DataKey } from "./kv-crypto";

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

/** Upstash Redis: i dati a breve termine (lib/kv-routes.ts). */
export function upstash(): Redis | null {
  // Priorità: variabili create dall'integrazione Vercel con prefisso SALDI, poi quelle standard
  const url =
    process.env.SALDI_KV_REST_API_URL ?? process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL;
  const token =
    process.env.SALDI_KV_REST_API_TOKEN ?? process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  if (redisClient?.url !== url) redisClient = { url, client: new Redis({ url, token }) };
  return redisClient.client;
}
let redisClient: { url: string; client: Redis } | null = null;

const pgByUrl = new Map<string, PostgresKv>();

/** Postgres via HTTP (driver serverless di Neon): niente connessioni da tenere aperte fra una richiesta e l'altra. */
export function postgresAt(url: string): PostgresKv {
  let kv = pgByUrl.get(url);
  if (!kv) {
    const sql = neon(url);
    kv = new PostgresKv({
      query: (s) => sql.query(s.text, s.params) as Promise<Row[]>,
      transaction: (ss) => sql.transaction(ss.map((s) => sql.query(s.text, s.params))) as Promise<Row[][]>,
    });
    pgByUrl.set(url, kv);
  }
  return kv;
}

/** Il database Postgres in uso (databaseUrl()). */
export function postgres(): PostgresKv | null {
  const url = databaseUrl();
  return url ? postgresAt(url) : null;
}

/** Lo stesso database anche se un indirizzo passa dal pooler di Neon e l'altro no. */
export function sameDatabase(a: string, b: string): boolean {
  const id = (u: string) => {
    try {
      const x = new URL(u);
      return `${x.hostname.replace("-pooler.", ".")}${x.port ? `:${x.port}` : ""}${x.pathname}`;
    } catch {
      return u;
    }
  };
  return id(a) === id(b);
}

/**
 * Il database di prima, quando se ne collega uno nuovo col prefisso SALDI (es. per spostarlo in UE):
 * SALDI_PREVIOUS_DATABASE_URL se c'è, altrimenti le variabili senza prefisso della vecchia integrazione.
 */
export function previousDatabaseUrl(): string | null {
  const current = databaseUrl();
  if (!current) return null;
  const candidates = [process.env.SALDI_PREVIOUS_DATABASE_URL, process.env.DATABASE_URL, process.env.POSTGRES_URL];
  return candidates.find((u): u is string => !!u && !sameDatabase(u, current)) ?? null;
}

/** La chiave di cifratura dei dati (SALDI_DATA_KEY); null se non è impostata. */
export function dataKey(): DataKey | null {
  return dataKeyFrom(process.env.SALDI_DATA_KEY);
}

/** Gli archivi senza cifratura: Postgres e Redis insieme se ci sono entrambi, altrimenti quello che c'è. */
export function plainKv(): Kv | null {
  const long = postgres();
  const short = upstash() as unknown as Kv | null;
  if (long && short) return new RoutedKv(new HotKv(long, short, (k) => isHot(k), hotPrefix(databaseUrl()!)), short, isShortLived);
  return long ?? short;
}

let composed: { sig: string; kv: Kv | null } | null = null;

/**
 * Dove Saldi salva i dati: a lungo termine su Postgres (Neon), a breve termine (lock, cache, token,
 * avvisi già mandati) su Redis (Upstash), dove c'è anche una copia dei dati letti a ogni apertura
 * (lib/kv-hot.ts); con SALDI_DATA_KEY tutto cifrato prima di uscire dall'app.
 * Con un solo archivio configurato va tutto lì.
 */
export function kv(): Kv | null {
  const sig = [databaseUrl(), upstash() ? "r" : "", process.env.SALDI_DATA_KEY ?? ""].join("|");
  if (composed?.sig !== sig) {
    const base = plainKv();
    const key = dataKey();
    composed = { sig, kv: base && key ? new EncryptedKv(base, key) : base };
  }
  return composed.kv;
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
