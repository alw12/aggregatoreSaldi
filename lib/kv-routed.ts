import type { Kv, KvMulti, KvType, ScoreMember, SetOptions, ZRangeOptions } from "./kv-types";

/**
 * Due archivi dietro gli stessi comandi: ogni chiave va in uno solo dei due, scelto dal nome.
 * Qui: Postgres per i dati a lungo termine, Redis per quelli che scadono presto (lib/kv-routes.ts).
 * Una transazione multi() che tocca entrambi è atomica dentro ciascun archivio, non fra i due.
 */
export class RoutedKv implements Kv {
  constructor(
    readonly long: Kv,
    readonly short: Kv,
    private isShort: (key: string) => boolean,
  ) {}

  storeFor(key: string): Kv {
    return this.isShort(key) ? this.short : this.long;
  }
  private split(keys: string[]): [string[], string[]] {
    const s = keys.filter(this.isShort);
    return [keys.filter((k) => !this.isShort(k)), s];
  }

  get<T = unknown>(key: string) {
    return this.storeFor(key).get<T>(key);
  }
  set<T = unknown>(key: string, value: T, opts?: SetOptions) {
    return this.storeFor(key).set(key, value, opts);
  }
  getdel<T = unknown>(key: string) {
    return this.storeFor(key).getdel<T>(key);
  }
  async mget<T extends unknown[] = unknown[]>(...keys: string[]): Promise<T> {
    const [l, s] = this.split(keys);
    const [lv, sv] = await Promise.all([l.length ? this.long.mget(...l) : [], s.length ? this.short.mget(...s) : []]);
    const by = new Map<string, unknown>();
    l.forEach((k, i) => by.set(k, lv[i] ?? null));
    s.forEach((k, i) => by.set(k, sv[i] ?? null));
    return keys.map((k) => by.get(k) ?? null) as T;
  }
  async del(...keys: string[]) {
    const [l, s] = this.split(keys);
    const [a, b] = await Promise.all([l.length ? this.long.del(...l) : 0, s.length ? this.short.del(...s) : 0]);
    return a + b;
  }
  incr(key: string) {
    return this.storeFor(key).incr(key);
  }
  expire(key: string, seconds: number) {
    return this.storeFor(key).expire(key, seconds);
  }
  ttl(key: string) {
    return this.storeFor(key).ttl(key);
  }
  type(key: string): Promise<KvType | "none"> {
    return this.storeFor(key).type(key);
  }
  hget<T = unknown>(key: string, field: string) {
    return this.storeFor(key).hget<T>(key, field);
  }
  hgetall<T extends Record<string, unknown> = Record<string, unknown>>(key: string) {
    return this.storeFor(key).hgetall<T>(key);
  }
  hset<T = unknown>(key: string, values: Record<string, T>) {
    return this.storeFor(key).hset(key, values);
  }
  hsetnx<T = unknown>(key: string, field: string, value: T) {
    return this.storeFor(key).hsetnx(key, field, value);
  }
  hdel(key: string, ...fields: string[]) {
    return this.storeFor(key).hdel(key, ...fields);
  }
  sadd<T = unknown>(key: string, m: T, ...ms: T[]) {
    return this.storeFor(key).sadd(key, m, ...ms);
  }
  srem<T = unknown>(key: string, ...ms: T[]) {
    return this.storeFor(key).srem(key, ...ms);
  }
  smembers<T extends unknown[] = string[]>(key: string) {
    return this.storeFor(key).smembers<T>(key);
  }
  zadd<T = unknown>(key: string, first: ScoreMember<T>, ...rest: ScoreMember<T>[]) {
    return this.storeFor(key).zadd(key, first, ...rest);
  }
  zrange<T extends unknown[] = unknown[]>(key: string, min: number | string, max: number | string, opts?: ZRangeOptions) {
    return this.storeFor(key).zrange<T>(key, min, max, opts);
  }
  zremrangebyscore(key: string, min: number | string, max: number | string) {
    return this.storeFor(key).zremrangebyscore(key, min, max);
  }
  lpush<T = unknown>(key: string, ...els: T[]) {
    return this.storeFor(key).lpush(key, ...els);
  }
  rpush<T = unknown>(key: string, ...els: T[]) {
    return this.storeFor(key).rpush(key, ...els);
  }
  ltrim(key: string, start: number, stop: number) {
    return this.storeFor(key).ltrim(key, start, stop);
  }
  lrange<T = unknown>(key: string, start: number, stop: number) {
    return this.storeFor(key).lrange<T>(key, start, stop);
  }
  /** Le chiavi sono poche: tutte in un giro solo (cursore "0" alla fine), da entrambi gli archivi. */
  async scan(cursor: string | number, opts: { match?: string; count?: number } = {}): Promise<[string, string[]]> {
    if (String(cursor) !== "0") return ["0", []];
    return ["0", await this.keys(opts.match ?? "*")];
  }
  async keys(pattern: string): Promise<string[]> {
    const [l, s] = await Promise.all([this.long.keys(pattern), this.short.keys(pattern)]);
    // Solo quelle nell'archivio giusto: una copia rimasta nell'altro non esiste per l'app
    return [...l.filter((k) => !this.isShort(k)), ...s.filter((k) => this.isShort(k))].sort();
  }
  multi(): KvMulti {
    return new RoutedMulti(this);
  }
}

type Op = { store: "long" | "short"; apply: (m: KvMulti) => void };

class RoutedMulti implements KvMulti {
  private ops: Op[] = [];
  constructor(private kv: RoutedKv) {}
  private push(key: string, apply: (m: KvMulti) => void): this {
    this.ops.push({ store: this.kv.storeFor(key) === this.kv.short ? "short" : "long", apply });
    return this;
  }
  set<T>(key: string, value: T, opts?: SetOptions) {
    return this.push(key, (m) => m.set(key, value, opts));
  }
  del(...keys: string[]) {
    for (const k of keys) this.push(k, (m) => m.del(k));
    return this;
  }
  expire(key: string, seconds: number) {
    return this.push(key, (m) => m.expire(key, seconds));
  }
  hset<T>(key: string, values: Record<string, T>) {
    return this.push(key, (m) => m.hset(key, values));
  }
  hdel(key: string, ...fields: string[]) {
    return this.push(key, (m) => m.hdel(key, ...fields));
  }
  sadd<T>(key: string, x: T, ...xs: T[]) {
    return this.push(key, (m) => m.sadd(key, x, ...xs));
  }
  srem<T>(key: string, ...xs: T[]) {
    return this.push(key, (m) => m.srem(key, ...xs));
  }
  zadd<T>(key: string, first: ScoreMember<T>, ...rest: ScoreMember<T>[]) {
    return this.push(key, (m) => m.zadd(key, first, ...rest));
  }
  lpush<T>(key: string, ...els: T[]) {
    return this.push(key, (m) => m.lpush(key, ...els));
  }
  rpush<T>(key: string, ...els: T[]) {
    return this.push(key, (m) => m.rpush(key, ...els));
  }
  async exec<T extends unknown[] = unknown[]>(): Promise<T> {
    const ops = this.ops;
    this.ops = [];
    const out: unknown[] = new Array(ops.length);
    for (const name of ["long", "short"] as const) {
      const idx = ops.flatMap((o, i) => (o.store === name ? [i] : []));
      if (!idx.length) continue;
      const m = this.kv[name].multi();
      for (const i of idx) ops[i].apply(m);
      const res = await m.exec();
      idx.forEach((i, j) => (out[i] = res[j]));
    }
    return out as T;
  }
}
