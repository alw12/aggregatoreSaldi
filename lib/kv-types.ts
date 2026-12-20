/**
 * I comandi "alla Redis" che Saldi usa per salvare i dati. Li implementa Postgres (lib/kv-postgres.ts);
 * il client Upstash Redis ha la stessa forma e resta solo come sorgente per copiare i dati vecchi.
 * Firme e risultati seguono Upstash, così il codice che salva e legge non cambia.
 */

export type KvType = "string" | "hash" | "list" | "set" | "zset";
export type SetOptions = { nx?: boolean; ex?: number; px?: number };
export type ScoreBound = number | "-inf" | "+inf" | `(${number}`;
export type ZRangeOptions = { byScore?: boolean; withScores?: boolean; rev?: boolean; offset?: number; count?: number };
export type ScoreMember<T> = { score: number; member: T };

/** I comandi che si possono mettere in una transazione (multi): ognuno è un'istruzione SQL sola. */
export interface KvWrites<R> {
  set<T = unknown>(key: string, value: T, opts?: SetOptions): R;
  del(...keys: string[]): R;
  expire(key: string, seconds: number): R;
  hset<T = unknown>(key: string, values: Record<string, T>): R;
  hdel(key: string, ...fields: string[]): R;
  sadd<T = unknown>(key: string, member: T, ...members: T[]): R;
  srem<T = unknown>(key: string, ...members: T[]): R;
  zadd<T = unknown>(key: string, first: ScoreMember<T>, ...rest: ScoreMember<T>[]): R;
  lpush<T = unknown>(key: string, ...elements: T[]): R;
  rpush<T = unknown>(key: string, ...elements: T[]): R;
}

export interface KvMulti extends KvWrites<KvMulti> {
  exec<T extends unknown[] = unknown[]>(): Promise<T>;
}

export interface Kv {
  get<T = unknown>(key: string): Promise<T | null>;
  set<T = unknown>(key: string, value: T, opts?: SetOptions): Promise<"OK" | null>;
  getdel<T = unknown>(key: string): Promise<T | null>;
  mget<T extends unknown[] = unknown[]>(...keys: string[]): Promise<T>;
  del(...keys: string[]): Promise<number>;
  incr(key: string): Promise<number>;
  expire(key: string, seconds: number): Promise<0 | 1>;
  ttl(key: string): Promise<number>;
  type(key: string): Promise<KvType | "none">;

  hget<T = unknown>(key: string, field: string): Promise<T | null>;
  hgetall<T extends Record<string, unknown> = Record<string, unknown>>(key: string): Promise<T | null>;
  hset<T = unknown>(key: string, values: Record<string, T>): Promise<number>;
  /** 1 se il campo non c'era ed è stato scritto, 0 se c'era già (e resta com'è). */
  hsetnx<T = unknown>(key: string, field: string, value: T): Promise<0 | 1>;
  hdel(key: string, ...fields: string[]): Promise<number>;

  sadd<T = unknown>(key: string, member: T, ...members: T[]): Promise<number>;
  srem<T = unknown>(key: string, ...members: T[]): Promise<number>;
  smembers<T extends unknown[] = string[]>(key: string): Promise<T>;

  zadd<T = unknown>(key: string, first: ScoreMember<T>, ...rest: ScoreMember<T>[]): Promise<number | null>;
  zrange<T extends unknown[] = unknown[]>(key: string, min: number | string, max: number | string, opts?: ZRangeOptions): Promise<T>;
  zremrangebyscore(key: string, min: number | string, max: number | string): Promise<number>;

  lpush<T = unknown>(key: string, ...elements: T[]): Promise<number>;
  rpush<T = unknown>(key: string, ...elements: T[]): Promise<number>;
  ltrim(key: string, start: number, stop: number): Promise<"OK">;
  lrange<T = unknown>(key: string, start: number, stop: number): Promise<T[]>;

  scan(cursor: string | number, opts?: { match?: string; count?: number }): Promise<[string, string[]]>;
  keys(pattern: string): Promise<string[]>;
  multi(): KvMulti;
}
