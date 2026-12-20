import { decode } from "./kv-postgres";
import { isSealed, open, openName, seal, sealName, type DataKey } from "./kv-crypto";
import type { Kv, KvMulti, KvType, ScoreMember, SetOptions, ZRangeOptions } from "./kv-types";

/**
 * Gli stessi comandi, con i dati cifrati prima di uscire dall'app (lib/kv-crypto.ts): né Postgres
 * né Redis vedono valori, nomi dei campi o membri in chiaro. Restano in chiaro solo i nomi delle
 * chiavi (saldi:budget, saldi:txa:<id conto>:<anno>…), i punteggi degli zset (date) e i contatori
 * di incr (tentativi di accesso, registrazioni OAuth), che devono restare numeri.
 *
 * Legge anche i dati scritti prima della cifratura: finché la riorganizzazione (lib/kv-maintenance.ts)
 * non li ha riscritti tutti, cerca i campi anche col nome in chiaro.
 */

export const CRYPTO_MARKER = "saldi:crypto";
export type CryptoMarker = { keyId: string; at: string };

const fieldAad = (key: string, field: string) => `${key}\u0000${field}`;
const memberText = (m: unknown) => (typeof m === "string" ? m : JSON.stringify(m));

export class EncryptedKv implements Kv {
  private legacyP: Promise<boolean> | null = null;
  constructor(
    readonly inner: Kv,
    private k: DataKey,
    legacy?: boolean,
  ) {
    if (legacy !== undefined) this.legacyP = Promise.resolve(legacy);
  }

  /** Ci possono essere dati in chiaro finché la riorganizzazione con questa chiave non è stata fatta. */
  private legacy(): Promise<boolean> {
    this.legacyP ??= this.inner
      .get<CryptoMarker>(CRYPTO_MARKER)
      .then((m) => m?.keyId !== this.k.id)
      .catch(() => true);
    return this.legacyP;
  }
  /** Dopo la riorganizzazione: niente più ricerche dei campi in chiaro in questo processo. */
  markClean() {
    this.legacyP = Promise.resolve(false);
  }

  private open(v: unknown, aad: string): unknown {
    if (!isSealed(v)) return v; // dato di prima della cifratura (già interpretato dall'archivio)
    try {
      // Come Upstash: una stringa che è JSON torna valore
      return decode(open(this.k, v, aad));
    } catch {
      throw new Error(`Non riesco a decifrare ${aad.split("\u0000")[0]}: SALDI_DATA_KEY è diversa da quella usata per cifrare i dati?`);
    }
  }
  private openName(n: string, key: string): string | null {
    if (!isSealed(n)) return null;
    try {
      return openName(this.k, n, key);
    } catch {
      throw new Error(`Non riesco a decifrare ${key}: SALDI_DATA_KEY è diversa da quella usata per cifrare i dati?`);
    }
  }
  sealValue(key: string, v: unknown) {
    return seal(this.k, v, key);
  }
  sealField(key: string, field: string, v: unknown) {
    return [sealName(this.k, field, key), seal(this.k, v, fieldAad(key, field))] as const;
  }
  sealMember(key: string, m: unknown) {
    return sealName(this.k, memberText(m), key);
  }
  sealHash(key: string, values: Record<string, unknown>) {
    return Object.fromEntries(Object.entries(values).map(([f, v]) => this.sealField(key, f, v)));
  }

  // ── Stringhe ───────────────────────────────────────────────
  async get<T = unknown>(key: string): Promise<T | null> {
    const v = await this.inner.get(key);
    return v === null ? null : (this.open(v, key) as T);
  }
  set<T = unknown>(key: string, value: T, opts?: SetOptions) {
    return this.inner.set(key, this.sealValue(key, value), opts);
  }
  async getdel<T = unknown>(key: string): Promise<T | null> {
    const v = await this.inner.getdel(key);
    return v === null ? null : (this.open(v, key) as T);
  }
  async mget<T extends unknown[] = unknown[]>(...keys: string[]): Promise<T> {
    const vs = await this.inner.mget(...keys);
    return vs.map((v, i) => (v === null || v === undefined ? null : this.open(v, keys[i]))) as T;
  }
  del(...keys: string[]) {
    return this.inner.del(...keys);
  }
  incr(key: string) {
    return this.inner.incr(key);
  }
  expire(key: string, seconds: number) {
    return this.inner.expire(key, seconds);
  }
  ttl(key: string) {
    return this.inner.ttl(key);
  }
  type(key: string): Promise<KvType | "none"> {
    return this.inner.type(key);
  }

  // ── Hash ───────────────────────────────────────────────────
  async hget<T = unknown>(key: string, field: string): Promise<T | null> {
    const v = await this.inner.hget(key, sealName(this.k, field, key));
    if (v !== null && v !== undefined) return this.open(v, fieldAad(key, field)) as T;
    if (!(await this.legacy())) return null;
    return ((await this.inner.hget(key, field)) ?? null) as T | null;
  }
  async hgetall<T extends Record<string, unknown> = Record<string, unknown>>(key: string): Promise<T | null> {
    const raw = await this.inner.hgetall(key);
    if (!raw) return null;
    const plain: Record<string, unknown> = {};
    const sealed: Record<string, unknown> = {};
    for (const [f, v] of Object.entries(raw)) {
      const name = this.openName(f, key);
      if (name === null) plain[f] = v;
      else sealed[name] = this.open(v, fieldAad(key, name));
    }
    // Un campo riscritto dopo la cifratura vince sulla sua copia in chiaro
    return { ...plain, ...sealed } as T;
  }
  async hset<T = unknown>(key: string, values: Record<string, T>) {
    if (!Object.keys(values).length) return 0;
    const n = await this.inner.hset(key, this.sealHash(key, values));
    if (await this.legacy()) await this.inner.hdel(key, ...Object.keys(values));
    return n;
  }
  async hsetnx<T = unknown>(key: string, field: string, value: T): Promise<0 | 1> {
    if ((await this.legacy()) && (await this.inner.hget(key, field)) !== null) return 0;
    const [f, v] = this.sealField(key, field, value);
    return this.inner.hsetnx(key, f, v);
  }
  async hdel(key: string, ...fields: string[]) {
    if (!fields.length) return 0;
    const sealed = fields.map((f) => sealName(this.k, f, key));
    return this.inner.hdel(key, ...sealed, ...((await this.legacy()) ? fields : []));
  }

  // ── Set ────────────────────────────────────────────────────
  sadd<T = unknown>(key: string, m: T, ...ms: T[]) {
    const [first, ...rest] = [m, ...ms].map((x) => this.sealMember(key, x));
    return this.inner.sadd(key, first, ...rest);
  }
  async srem<T = unknown>(key: string, ...ms: T[]) {
    if (!ms.length) return 0;
    const sealed = ms.map((x) => this.sealMember(key, x));
    return this.inner.srem<unknown>(key, ...sealed, ...((await this.legacy()) ? ms : []));
  }
  async smembers<T extends unknown[] = string[]>(key: string): Promise<T> {
    const raw = await this.inner.smembers<unknown[]>(key);
    const out = raw.map((m) => (typeof m === "string" && isSealed(m) ? decode(this.openName(m, key)) : m));
    return [...new Map(out.map((m) => [memberText(m), m])).values()] as T;
  }

  // ── Insiemi ordinati ───────────────────────────────────────
  zadd<T = unknown>(key: string, first: ScoreMember<T>, ...rest: ScoreMember<T>[]) {
    const [a, ...b] = [first, ...rest].map((i) => ({ score: i.score, member: this.sealMember(key, i.member) }));
    return this.inner.zadd(key, a, ...b);
  }
  async zrange<T extends unknown[] = unknown[]>(key: string, min: number | string, max: number | string, opts?: ZRangeOptions): Promise<T> {
    const raw = await this.inner.zrange<unknown[]>(key, min, max, opts);
    const m = (x: unknown) => (typeof x === "string" && isSealed(x) ? decode(this.openName(x, key)) : x);
    return (opts?.withScores ? raw.map((x, i) => (i % 2 === 0 ? m(x) : x)) : raw.map(m)) as T;
  }
  zremrangebyscore(key: string, min: number | string, max: number | string) {
    return this.inner.zremrangebyscore(key, min, max);
  }

  // ── Liste ──────────────────────────────────────────────────
  lpush<T = unknown>(key: string, ...els: T[]) {
    return this.inner.lpush(key, ...els.map((e) => this.sealValue(key, e)));
  }
  rpush<T = unknown>(key: string, ...els: T[]) {
    return this.inner.rpush(key, ...els.map((e) => this.sealValue(key, e)));
  }
  ltrim(key: string, start: number, stop: number) {
    return this.inner.ltrim(key, start, stop);
  }
  async lrange<T = unknown>(key: string, start: number, stop: number): Promise<T[]> {
    return (await this.inner.lrange(key, start, stop)).map((v) => this.open(v, key)) as T[];
  }

  // ── Chiavi ─────────────────────────────────────────────────
  scan(cursor: string | number, opts?: { match?: string; count?: number }) {
    return this.inner.scan(cursor, opts);
  }
  keys(pattern: string) {
    return this.inner.keys(pattern);
  }
  multi(): KvMulti {
    return new EncryptedMulti(this, this.inner.multi());
  }
}

/** Nelle transazioni si scrive solo cifrato (le copie in chiaro le toglie il del che precede, come nel ripristino). */
class EncryptedMulti implements KvMulti {
  constructor(
    private e: EncryptedKv,
    private m: KvMulti,
  ) {}
  set<T>(key: string, value: T, opts?: SetOptions) {
    this.m.set(key, this.e.sealValue(key, value), opts);
    return this;
  }
  del(...keys: string[]) {
    this.m.del(...keys);
    return this;
  }
  expire(key: string, seconds: number) {
    this.m.expire(key, seconds);
    return this;
  }
  hset<T>(key: string, values: Record<string, T>) {
    this.m.hset(key, this.e.sealHash(key, values));
    return this;
  }
  hdel(key: string, ...fields: string[]) {
    this.m.hdel(key, ...fields.map((f) => this.e.sealField(key, f, null)[0]), ...fields);
    return this;
  }
  sadd<T>(key: string, x: T, ...xs: T[]) {
    const [a, ...b] = [x, ...xs].map((v) => this.e.sealMember(key, v));
    this.m.sadd(key, a, ...b);
    return this;
  }
  srem<T>(key: string, ...xs: T[]) {
    this.m.srem<unknown>(key, ...xs.map((v) => this.e.sealMember(key, v)), ...xs);
    return this;
  }
  zadd<T>(key: string, first: ScoreMember<T>, ...rest: ScoreMember<T>[]) {
    const [a, ...b] = [first, ...rest].map((i) => ({ score: i.score, member: this.e.sealMember(key, i.member) }));
    this.m.zadd(key, a, ...b);
    return this;
  }
  lpush<T>(key: string, ...els: T[]) {
    this.m.lpush(key, ...els.map((v) => this.e.sealValue(key, v)));
    return this;
  }
  rpush<T>(key: string, ...els: T[]) {
    this.m.rpush(key, ...els.map((v) => this.e.sealValue(key, v)));
    return this;
  }
  exec<T extends unknown[] = unknown[]>(): Promise<T> {
    return this.m.exec<T>();
  }
}
