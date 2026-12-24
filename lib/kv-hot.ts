import { createHash } from "node:crypto";
import type { Kv, KvMulti, KvType, ScoreMember, SetOptions, ZRangeOptions } from "./kv-types";

/**
 * Le chiavi lette a ogni apertura (lib/kv-routes.ts, isHot) hanno una copia su Redis; l'originale resta su
 * Postgres. Si legge la copia, e Postgres solo se manca: se Redis si svuota o non risponde non si perde niente.
 *
 * Come resta giusta: chi scrive mette prima un segnaposto al posto della copia, poi scrive su Postgres. Finché c'è
 * il segnaposto si legge da Postgres e nessuno può salvare una copia (SET NX), nemmeno chi aveva cominciato a
 * leggere il valore vecchio un attimo prima. Sta sotto la cifratura: anche su Redis arrivano dati già cifrati.
 */
const COPY_SECONDS = 12 * 3600;
// Più di quanto può durare una scrittura su Postgres
const WRITING_SECONDS = 30;

type Kind = "string" | "hash" | "set";
type Copy = { t: Kind; v: unknown } | { w: 1 };

/** Le copie di un database non valgono per un altro (Neon spostato in un'altra regione). */
export const hotPrefix = (databaseUrl: string) => `hot:${createHash("sha256").update(databaseUrl).digest("hex").slice(0, 8)}:`;

export class HotKv implements Kv {
  constructor(
    readonly main: Kv,
    private redis: Kv,
    private isHot: (key: string) => boolean,
    private prefix: string,
  ) {}

  private async cached<T>(key: string, t: Kind, load: () => Promise<T>): Promise<T> {
    if (!this.isHot(key)) return load();
    const copy = await this.redis.get<Copy>(this.prefix + key).catch(() => undefined);
    if (copy && "t" in copy && copy.t === t) return copy.v as T;
    const v = await load();
    // undefined = Redis non risponde; un segnaposto = qualcuno sta scrivendo
    if (copy === null) await this.save(key, t, v);
    return v;
  }
  private async save(key: string, t: Kind, v: unknown) {
    // Se non riesce (Redis giù, valore troppo grande) la prossima lettura torna su Postgres
    await this.redis.set<Copy>(this.prefix + key, { t, v }, { nx: true, ex: COPY_SECONDS }).catch(() => null);
  }
  /** Prima di ogni scrittura. Con Redis giù si scrive lo stesso: l'originale conta più della copia. */
  async writing(keys: string[]) {
    const hot = [...new Set(keys)].filter(this.isHot);
    await Promise.all(
      hot.map((k) =>
        this.redis.set<Copy>(this.prefix + k, { w: 1 }, { ex: WRITING_SECONDS }).catch((e: unknown) => {
          console.error(`Copia su Redis non aggiornata: ${k}`, e instanceof Error ? e.message : e);
        }),
      ),
    );
  }
  private async write<T>(key: string, run: () => Promise<T>): Promise<T> {
    await this.writing([key]);
    return run();
  }

  get<T = unknown>(key: string): Promise<T | null> {
    return this.cached(key, "string", () => this.main.get<T>(key));
  }
  async mget<T extends unknown[] = unknown[]>(...keys: string[]): Promise<T> {
    const hot = keys.filter(this.isHot);
    if (!hot.length) return this.main.mget<T>(...keys);
    const copies = await this.redis.mget<(Copy | null)[]>(...hot.map((k) => this.prefix + k)).catch(() => null);
    const found = new Map<string, unknown>();
    const free = new Set<string>();
    copies?.forEach((c, i) => {
      if (c === null) free.add(hot[i]);
      else if ("t" in c && c.t === "string") found.set(hot[i], c.v);
    });
    const rest = [...new Set(keys)].filter((k) => !found.has(k));
    if (rest.length) {
      const values = await this.main.mget(...rest);
      rest.forEach((k, i) => found.set(k, values[i] ?? null));
      await Promise.all(rest.filter((k) => free.has(k)).map((k) => this.save(k, "string", found.get(k))));
    }
    return keys.map((k) => found.get(k) ?? null) as T;
  }
  hgetall<T extends Record<string, unknown> = Record<string, unknown>>(key: string): Promise<T | null> {
    return this.cached(key, "hash", () => this.main.hgetall<T>(key));
  }
  async hget<T = unknown>(key: string, field: string): Promise<T | null> {
    if (!this.isHot(key)) return this.main.hget<T>(key, field);
    const all = await this.hgetall(key);
    return all && Object.hasOwn(all, field) ? (all[field] as T) : null;
  }
  smembers<T extends unknown[] = string[]>(key: string): Promise<T> {
    return this.cached(key, "set", () => this.main.smembers<T>(key));
  }

  // ── Scritture: segnaposto, poi Postgres ─────────────────────
  set<T = unknown>(key: string, value: T, opts?: SetOptions) {
    return this.write(key, () => this.main.set(key, value, opts));
  }
  getdel<T = unknown>(key: string) {
    return this.write(key, () => this.main.getdel<T>(key));
  }
  async del(...keys: string[]) {
    await this.writing(keys);
    return this.main.del(...keys);
  }
  incr(key: string) {
    return this.write(key, () => this.main.incr(key));
  }
  expire(key: string, seconds: number) {
    return this.write(key, () => this.main.expire(key, seconds));
  }
  hset<T = unknown>(key: string, values: Record<string, T>) {
    return this.write(key, () => this.main.hset(key, values));
  }
  hsetnx<T = unknown>(key: string, field: string, value: T) {
    return this.write(key, () => this.main.hsetnx(key, field, value));
  }
  hdel(key: string, ...fields: string[]) {
    return this.write(key, () => this.main.hdel(key, ...fields));
  }
  sadd<T = unknown>(key: string, m: T, ...ms: T[]) {
    return this.write(key, () => this.main.sadd(key, m, ...ms));
  }
  srem<T = unknown>(key: string, ...ms: T[]) {
    return this.write(key, () => this.main.srem(key, ...ms));
  }
  zadd<T = unknown>(key: string, first: ScoreMember<T>, ...rest: ScoreMember<T>[]) {
    return this.write(key, () => this.main.zadd(key, first, ...rest));
  }
  zremrangebyscore(key: string, min: number | string, max: number | string) {
    return this.write(key, () => this.main.zremrangebyscore(key, min, max));
  }
  lpush<T = unknown>(key: string, ...els: T[]) {
    return this.write(key, () => this.main.lpush(key, ...els));
  }
  rpush<T = unknown>(key: string, ...els: T[]) {
    return this.write(key, () => this.main.rpush(key, ...els));
  }
  ltrim(key: string, start: number, stop: number) {
    return this.write(key, () => this.main.ltrim(key, start, stop));
  }
  multi(): KvMulti {
    return new HotMulti(this, this.main.multi());
  }

  // ── Il resto sempre da Postgres ─────────────────────────────
  ttl(key: string) {
    return this.main.ttl(key);
  }
  type(key: string): Promise<KvType | "none"> {
    return this.main.type(key);
  }
  zrange<T extends unknown[] = unknown[]>(key: string, min: number | string, max: number | string, opts?: ZRangeOptions) {
    return this.main.zrange<T>(key, min, max, opts);
  }
  lrange<T = unknown>(key: string, start: number, stop: number) {
    return this.main.lrange<T>(key, start, stop);
  }
  scan(cursor: string | number, opts?: { match?: string; count?: number }) {
    return this.main.scan(cursor, opts);
  }
  keys(pattern: string) {
    return this.main.keys(pattern);
  }
}

class HotMulti implements KvMulti {
  private touched: string[] = [];
  constructor(
    private kv: HotKv,
    private m: KvMulti,
  ) {}
  private on(keys: string[], apply: () => void): this {
    this.touched.push(...keys);
    apply();
    return this;
  }
  set<T>(key: string, value: T, opts?: SetOptions) {
    return this.on([key], () => this.m.set(key, value, opts));
  }
  del(...keys: string[]) {
    return this.on(keys, () => this.m.del(...keys));
  }
  expire(key: string, seconds: number) {
    return this.on([key], () => this.m.expire(key, seconds));
  }
  hset<T>(key: string, values: Record<string, T>) {
    return this.on([key], () => this.m.hset(key, values));
  }
  hdel(key: string, ...fields: string[]) {
    return this.on([key], () => this.m.hdel(key, ...fields));
  }
  sadd<T>(key: string, x: T, ...xs: T[]) {
    return this.on([key], () => this.m.sadd(key, x, ...xs));
  }
  srem<T>(key: string, ...xs: T[]) {
    return this.on([key], () => this.m.srem(key, ...xs));
  }
  zadd<T>(key: string, first: ScoreMember<T>, ...rest: ScoreMember<T>[]) {
    return this.on([key], () => this.m.zadd(key, first, ...rest));
  }
  lpush<T>(key: string, ...els: T[]) {
    return this.on([key], () => this.m.lpush(key, ...els));
  }
  rpush<T>(key: string, ...els: T[]) {
    return this.on([key], () => this.m.rpush(key, ...els));
  }
  async exec<T extends unknown[] = unknown[]>(): Promise<T> {
    await this.kv.writing(this.touched);
    this.touched = [];
    return this.m.exec<T>();
  }
}
