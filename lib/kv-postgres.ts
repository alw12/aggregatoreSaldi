import type { BackupEntry } from "./backup";
import type { Kv, KvMulti, KvType, KvWrites, ScoreMember, SetOptions, ZRangeOptions } from "./kv-types";

/**
 * I comandi di lib/kv-types.ts su una tabella Postgres sola:
 *
 *   kv(key, type, value jsonb, expires_at)
 *
 * - string: il valore così com'è (oggetti e liste restano JSON interrogabili in SQL)
 * - hash:   oggetto { campo: valore }        - set:  oggetto { membro: true }
 * - zset:   oggetto { membro: punteggio }    - list: array JSON
 *
 * Ogni comando è un'istruzione SQL sola (atomica anche con più richieste insieme), quindi una
 * transazione multi() è una lista di istruzioni mandate insieme. Le chiavi scadute e gli hash/set
 * vuoti valgono come inesistenti (come in Redis) e li toglie purge() dal job giornaliero.
 */

export type Row = Record<string, unknown>;
/** Una riga della tabella com'è, per copiarla da un database all'altro. */
export type RawRow = { key: string; type: KvType; value: unknown; expires_at: string | null };
export type Stmt = { text: string; params: unknown[] };
/** Il collegamento al database: Neon via HTTP in produzione, PGlite nei test. */
export interface Sql {
  query(s: Stmt): Promise<Row[]>;
  transaction(s: Stmt[]): Promise<Row[][]>;
}

type Cmd<T> = Stmt & { map: (rows: Row[]) => T };

const SCHEMA: Stmt[] = [
  {
    text: `create table if not exists kv (
      key text collate "C" primary key,
      type text not null check (type in ('string', 'hash', 'list', 'set', 'zset')),
      value jsonb not null,
      expires_at timestamptz
    )`,
    params: [],
  },
  { text: "create index if not exists kv_expires_at on kv (expires_at) where expires_at is not null", params: [] },
];

/** La chiave esiste: non è scaduta e, se è un contenitore, non è vuota. */
const live = (t: string) =>
  `((${t}.expires_at is null or ${t}.expires_at > now()) and (${t}.type = 'string' or (${t}.value <> '{}'::jsonb and ${t}.value <> '[]'::jsonb)))`;
const EXPIRES = (p: string) => `case when ${p}::float8 is null then null else now() + make_interval(secs => ${p}::float8) end`;

const json = (v: unknown) => JSON.stringify(v === undefined ? null : v);
/** Membri di set e zset sono testo: come Upstash, quello che non è una stringa diventa JSON. */
const member = (m: unknown) => (typeof m === "string" ? m : JSON.stringify(m));
/** Come la deserializzazione automatica di Upstash: una stringa che è JSON torna valore (salvo numeri che perderebbero cifre). */
export function decode(v: unknown): unknown {
  if (typeof v !== "string") return v;
  try {
    const parsed: unknown = JSON.parse(v);
    if (typeof parsed === "number" && String(parsed) !== v) return v;
    return parsed;
  } catch {
    return v;
  }
}
const decodeValues = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, decode(v)]));
const num = (v: unknown) => Number(v ?? 0);

/** Glob di Redis (*, ?, [abc], \x) in espressione regolare per l'operatore ~ di Postgres. */
export function globToRegex(glob: string): string {
  let out = "^";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*") out += ".*";
    else if (c === "?") out += ".";
    else if (c === "\\" && i + 1 < glob.length) out += `\\${glob[++i]}`;
    else if (c === "[") {
      const end = glob.indexOf("]", i + 1);
      if (end < 0) out += "\\[";
      else {
        const body = glob.slice(i + 1, end).replace(/^!/, "^").replace(/\\/g, "\\\\");
        out += `[${body}]`;
        i = end;
      }
    } else out += /[.+^${}()|\]\\]/.test(c) ? `\\${c}` : c;
  }
  return `${out}$`;
}

/** Estremo di un intervallo di punteggi: numero, "-inf"/"+inf", "(x" per escluderlo. */
function bound(b: number | string): { v: number; open: boolean } {
  if (typeof b === "number") return { v: b, open: false };
  const open = b.startsWith("(");
  const s = open ? b.slice(1) : b;
  const v = s === "-inf" ? -Infinity : s === "+inf" || s === "inf" ? Infinity : Number(s);
  if (Number.isNaN(v)) throw new Error(`Punteggio non valido: ${b}`);
  return { v, open };
}
const inRange = (s: number, lo: { v: number; open: boolean }, hi: { v: number; open: boolean }) =>
  (lo.open ? s > lo.v : s >= lo.v) && (hi.open ? s < hi.v : s <= hi.v);
const float = (v: number) => (v === Infinity ? "Infinity" : v === -Infinity ? "-Infinity" : v);

/** Indici di Redis (negativi dalla fine, estremi inclusi) su una lista lunga n. */
function slice<T>(xs: T[], start: number, stop: number): T[] {
  const n = xs.length;
  const a = Math.max(start < 0 ? n + start : start, 0);
  const b = Math.min(stop < 0 ? n + stop : stop, n - 1);
  return a > b ? [] : xs.slice(a, b + 1);
}

/** Inserisce o fonde un contenitore oggetto (hash, set, zset); restituisce quante voci sono nuove. */
function mergeObject(type: "hash" | "set" | "zset", key: string, obj: Record<string, unknown>): Cmd<number> {
  return {
    text: `with old as (select value from kv where key = $1 and type = '${type}' and ${live("kv")})
      insert into kv as t (key, type, value) values ($1, '${type}', $2::jsonb)
      on conflict (key) do update set
        value = case when ${live("t")} and t.type = '${type}' then t.value || excluded.value else excluded.value end,
        expires_at = case when ${live("t")} then t.expires_at else null end,
        type = '${type}'
      returning (select count(*)::int from jsonb_object_keys($2::jsonb) as k(f)
        where not coalesce((select o.value ? k.f from old o), false)) as n`,
    params: [key, json(obj)],
    map: (rows) => num(rows[0]?.n),
  };
}

/** Toglie voci da un contenitore oggetto; restituisce quante c'erano. */
function removeFields(type: "hash" | "set", key: string, fields: string[]): Cmd<number> {
  return {
    text: `with old as (select value from kv where key = $1 and type = '${type}' and ${live("kv")})
      update kv set value = kv.value - array(select jsonb_array_elements_text($2::jsonb))
      where key = $1 and type = '${type}' and ${live("kv")}
      returning (select count(distinct f.x)::int from jsonb_array_elements_text($2::jsonb) as f(x)
        where coalesce((select o.value ? f.x from old o), false)) as n`,
    params: [key, json(fields)],
    map: (rows) => num(rows[0]?.n),
  };
}

function pushList(key: string, elements: unknown[], left: boolean): Cmd<number> {
  const add = left ? [...elements].reverse() : elements;
  return {
    text: `insert into kv as t (key, type, value) values ($1, 'list', $2::jsonb)
      on conflict (key) do update set
        value = case when ${live("t")} and t.type = 'list' then ${left ? "excluded.value || t.value" : "t.value || excluded.value"} else excluded.value end,
        expires_at = case when ${live("t")} then t.expires_at else null end,
        type = 'list'
      returning jsonb_array_length(value) as n`,
    params: [key, json(add)],
    map: (rows) => num(rows[0]?.n),
  };
}

/** Le istruzioni dei comandi che scrivono, uguali da soli e dentro multi(). */
const writes = {
  set(key: string, value: unknown, opts?: SetOptions): Cmd<"OK" | null> {
    const secs = opts?.ex ?? (opts?.px !== undefined ? opts.px / 1000 : null);
    return {
      text: `insert into kv as t (key, type, value, expires_at) values ($1, 'string', $2::jsonb, ${EXPIRES("$3")})
        on conflict (key) do update set type = 'string', value = excluded.value, expires_at = excluded.expires_at
        ${opts?.nx ? `where not ${live("t")}` : ""}
        returning 1 as ok`,
      params: [key, json(value), secs],
      map: (rows) => (rows.length ? "OK" : null),
    };
  },
  del(...keys: string[]): Cmd<number> {
    return {
      text: `delete from kv where key in (select jsonb_array_elements_text($1::jsonb)) returning ${live("kv")} as live`,
      params: [json(keys)],
      map: (rows) => rows.filter((r) => r.live === true).length,
    };
  },
  expire(key: string, seconds: number): Cmd<0 | 1> {
    return {
      text: `update kv set expires_at = now() + make_interval(secs => $2::float8) where key = $1 and ${live("kv")} returning 1 as ok`,
      params: [key, seconds],
      map: (rows) => (rows.length ? 1 : 0),
    };
  },
  hset: (key: string, values: Record<string, unknown>) => mergeObject("hash", key, values),
  hdel: (key: string, ...fields: string[]) => removeFields("hash", key, fields),
  sadd: (key: string, ...members: unknown[]) => mergeObject("set", key, Object.fromEntries(members.map((m) => [member(m), true]))),
  srem: (key: string, ...members: unknown[]) => removeFields("set", key, members.map(member)),
  zadd: (key: string, ...items: ScoreMember<unknown>[]) =>
    mergeObject("zset", key, Object.fromEntries(items.map((i) => [member(i.member), Number(i.score)]))),
  lpush: (key: string, ...elements: unknown[]) => pushList(key, elements, true),
  rpush: (key: string, ...elements: unknown[]) => pushList(key, elements, false),
};

class Multi implements KvMulti {
  private cmds: Cmd<unknown>[] = [];
  constructor(private run: (cmds: Cmd<unknown>[]) => Promise<unknown[]>) {}
  private push(c: Cmd<unknown>): this {
    this.cmds.push(c);
    return this;
  }
  set<T>(key: string, value: T, opts?: SetOptions) {
    return this.push(writes.set(key, value, opts));
  }
  del(...keys: string[]) {
    return this.push(writes.del(...keys));
  }
  expire(key: string, seconds: number) {
    return this.push(writes.expire(key, seconds));
  }
  hset<T>(key: string, values: Record<string, T>) {
    return this.push(writes.hset(key, values));
  }
  hdel(key: string, ...fields: string[]) {
    return this.push(writes.hdel(key, ...fields));
  }
  sadd<T>(key: string, m: T, ...ms: T[]) {
    return this.push(writes.sadd(key, m, ...ms));
  }
  srem<T>(key: string, ...ms: T[]) {
    return this.push(writes.srem(key, ...ms));
  }
  zadd<T>(key: string, first: ScoreMember<T>, ...rest: ScoreMember<T>[]) {
    return this.push(writes.zadd(key, first, ...rest));
  }
  lpush<T>(key: string, ...els: T[]) {
    return this.push(writes.lpush(key, ...els));
  }
  rpush<T>(key: string, ...els: T[]) {
    return this.push(writes.rpush(key, ...els));
  }
  async exec<T extends unknown[] = unknown[]>(): Promise<T> {
    const cmds = this.cmds;
    this.cmds = [];
    return (cmds.length ? await this.run(cmds) : []) as T;
  }
}

export class PostgresKv implements Kv, KvWrites<Promise<unknown>> {
  private ready: Promise<void> | null = null;
  constructor(private sql: Sql) {}

  /** Crea la tabella la prima volta (una volta per processo). */
  private ensure(): Promise<void> {
    this.ready ??= this.sql.transaction(SCHEMA).then(
      () => undefined,
      (e: unknown) => {
        this.ready = null;
        throw e;
      },
    );
    return this.ready;
  }
  private async run<T>(c: Cmd<T>): Promise<T> {
    await this.ensure();
    return c.map(await this.sql.query(c));
  }
  private async read(key: string, type?: KvType): Promise<{ type: KvType; value: unknown } | null> {
    const rows = await this.run<Row[]>({
      text: `select type, value from kv where key = $1 and ${live("kv")}`,
      params: [key],
      map: (r) => r,
    });
    const row = rows[0] as { type: KvType; value: unknown } | undefined;
    if (!row) return null;
    if (type && row.type !== type) throw new Error(`WRONGTYPE ${key} è ${row.type}, non ${type}`);
    return row;
  }

  // ── Stringhe ───────────────────────────────────────────────
  async get<T = unknown>(key: string): Promise<T | null> {
    const row = await this.read(key, "string");
    return row ? (decode(row.value) as T) : null;
  }
  set<T = unknown>(key: string, value: T, opts?: SetOptions) {
    return this.run(writes.set(key, value, opts));
  }
  getdel<T = unknown>(key: string): Promise<T | null> {
    return this.run({
      text: `delete from kv where key = $1 and type = 'string' returning value, ${live("kv")} as live`,
      params: [key],
      map: (rows) => (rows[0]?.live === true ? (decode(rows[0].value) as T) : null),
    });
  }
  mget<T extends unknown[] = unknown[]>(...keys: string[]): Promise<T> {
    return this.run({
      text: `select key, value from kv where key in (select jsonb_array_elements_text($1::jsonb)) and type = 'string' and ${live("kv")}`,
      params: [json(keys)],
      map: (rows) => {
        const by = new Map(rows.map((r) => [r.key as string, decode(r.value)]));
        return keys.map((k) => (by.has(k) ? by.get(k) : null)) as T;
      },
    });
  }
  del(...keys: string[]) {
    return keys.length ? this.run(writes.del(...keys)) : Promise.resolve(0);
  }
  incr(key: string): Promise<number> {
    return this.run({
      text: `insert into kv as t (key, type, value) values ($1, 'string', '1'::jsonb)
        on conflict (key) do update set
          value = case when ${live("t")} then to_jsonb((t.value #>> '{}')::bigint + 1) else '1'::jsonb end,
          expires_at = case when ${live("t")} then t.expires_at else null end,
          type = 'string'
        returning value #>> '{}' as n`,
      params: [key],
      map: (rows) => num(rows[0]?.n),
    });
  }
  expire(key: string, seconds: number) {
    return this.run(writes.expire(key, seconds));
  }
  ttl(key: string): Promise<number> {
    return this.run({
      text: `select case when expires_at is null then -1
          else greatest(0, round(extract(epoch from expires_at - now())))::int end as ttl
        from kv where key = $1 and ${live("kv")}`,
      params: [key],
      map: (rows) => (rows.length ? num(rows[0].ttl) : -2),
    });
  }
  async type(key: string): Promise<KvType | "none"> {
    return (await this.read(key))?.type ?? "none";
  }

  // ── Hash ───────────────────────────────────────────────────
  hget<T = unknown>(key: string, field: string): Promise<T | null> {
    return this.run({
      text: `select value -> $2::text as v from kv where key = $1 and type = 'hash' and ${live("kv")}`,
      params: [key, field],
      map: (rows) => {
        const v = rows[0]?.v;
        return v === undefined || v === null ? null : (decode(v) as T);
      },
    });
  }
  async hgetall<T extends Record<string, unknown> = Record<string, unknown>>(key: string): Promise<T | null> {
    const row = await this.read(key, "hash");
    return row ? (decodeValues(row.value as Record<string, unknown>) as T) : null;
  }
  hset<T = unknown>(key: string, values: Record<string, T>) {
    return Object.keys(values).length ? this.run(writes.hset(key, values)) : Promise.resolve(0);
  }
  hsetnx<T = unknown>(key: string, field: string, value: T): Promise<0 | 1> {
    return this.run({
      text: `insert into kv as t (key, type, value) values ($1, 'hash', jsonb_build_object($2::text, $3::jsonb))
        on conflict (key) do update set
          value = case when ${live("t")} and t.type = 'hash' then t.value || excluded.value else excluded.value end,
          expires_at = case when ${live("t")} then t.expires_at else null end,
          type = 'hash'
        where not (${live("t")} and t.type = 'hash' and t.value ? $2::text)
        returning 1 as ok`,
      params: [key, field, json(value)],
      map: (rows) => (rows.length ? 1 : 0),
    });
  }
  hdel(key: string, ...fields: string[]) {
    return fields.length ? this.run(writes.hdel(key, ...fields)) : Promise.resolve(0);
  }

  // ── Set ────────────────────────────────────────────────────
  sadd<T = unknown>(key: string, m: T, ...ms: T[]) {
    return this.run(writes.sadd(key, m, ...ms));
  }
  srem<T = unknown>(key: string, ...ms: T[]) {
    return ms.length ? this.run(writes.srem(key, ...ms)) : Promise.resolve(0);
  }
  async smembers<T extends unknown[] = string[]>(key: string): Promise<T> {
    const row = await this.read(key, "set");
    return (row ? Object.keys(row.value as object).map(decode) : []) as T;
  }

  // ── Insiemi ordinati ───────────────────────────────────────
  zadd<T = unknown>(key: string, first: ScoreMember<T>, ...rest: ScoreMember<T>[]) {
    return this.run(writes.zadd(key, first, ...rest));
  }
  async zrange<T extends unknown[] = unknown[]>(key: string, min: number | string, max: number | string, opts: ZRangeOptions = {}): Promise<T> {
    const row = await this.read(key, "zset");
    let items = Object.entries((row?.value ?? {}) as Record<string, number>)
      .map(([m, s]) => ({ m, s: Number(s) }))
      .sort((a, b) => a.s - b.s || (a.m < b.m ? -1 : a.m > b.m ? 1 : 0));
    if (opts.byScore) {
      const lo = bound(opts.rev ? max : min);
      const hi = bound(opts.rev ? min : max);
      items = items.filter((i) => inRange(i.s, lo, hi));
      if (opts.rev) items.reverse();
    } else {
      if (opts.rev) items.reverse();
      items = slice(items, Number(min), Number(max));
    }
    if (opts.offset !== undefined || opts.count !== undefined) {
      const from = opts.offset ?? 0;
      items = items.slice(from, opts.count === undefined || opts.count < 0 ? undefined : from + opts.count);
    }
    return (opts.withScores ? items.flatMap((i) => [decode(i.m), i.s]) : items.map((i) => decode(i.m))) as T;
  }
  zremrangebyscore(key: string, min: number | string, max: number | string): Promise<number> {
    const lo = bound(min);
    const hi = bound(max);
    return this.run({
      text: `with gone as (
          select e.key from kv, jsonb_each(kv.value) as e
          where kv.key = $1 and kv.type = 'zset' and ${live("kv")}
            and (case when $3::boolean then (e.value)::float8 > $2::float8 else (e.value)::float8 >= $2::float8 end)
            and (case when $5::boolean then (e.value)::float8 < $4::float8 else (e.value)::float8 <= $4::float8 end)
        )
        update kv set value = kv.value - array(select key from gone)
        where key = $1 and type = 'zset' and ${live("kv")}
        returning (select count(*)::int from gone) as n`,
      params: [key, float(lo.v), lo.open, float(hi.v), hi.open],
      map: (rows) => num(rows[0]?.n),
    });
  }

  // ── Liste ──────────────────────────────────────────────────
  lpush<T = unknown>(key: string, ...els: T[]) {
    return this.run(writes.lpush(key, ...els));
  }
  rpush<T = unknown>(key: string, ...els: T[]) {
    return this.run(writes.rpush(key, ...els));
  }
  ltrim(key: string, start: number, stop: number): Promise<"OK"> {
    return this.run({
      text: `update kv set value = coalesce((
          select jsonb_agg(a.e order by a.i) from jsonb_array_elements(kv.value) with ordinality as a(e, i)
          where a.i - 1 >= (case when $2::int < 0 then jsonb_array_length(kv.value) + $2::int else $2::int end)
            and a.i - 1 <= (case when $3::int < 0 then jsonb_array_length(kv.value) + $3::int else $3::int end)
        ), '[]'::jsonb)
        where key = $1 and type = 'list' and ${live("kv")}`,
      params: [key, start, stop],
      map: () => "OK" as const,
    });
  }
  async lrange<T = unknown>(key: string, start: number, stop: number): Promise<T[]> {
    const row = await this.read(key, "list");
    return slice((row?.value ?? []) as unknown[], start, stop).map(decode) as T[];
  }

  // ── Chiavi ─────────────────────────────────────────────────
  /** Il cursore è la posizione nell'elenco ordinato delle chiavi; "0" quando sono finite. */
  scan(cursor: string | number, opts: { match?: string; count?: number } = {}): Promise<[string, string[]]> {
    const from = Number(cursor) || 0;
    const count = Math.max(1, opts.count ?? 10);
    return this.run({
      text: `select key from kv where ${live("kv")} and key ~ $1 order by key limit $2::int offset $3::int`,
      params: [globToRegex(opts.match ?? "*"), count, from],
      map: (rows) => [rows.length < count ? "0" : String(from + count), rows.map((r) => r.key as string)],
    });
  }
  keys(pattern: string): Promise<string[]> {
    return this.run({
      text: `select key from kv where ${live("kv")} and key ~ $1 order by key`,
      params: [globToRegex(pattern)],
      map: (rows) => rows.map((r) => r.key as string),
    });
  }
  multi(): KvMulti {
    return new Multi(async (cmds) => {
      await this.ensure();
      const results = await this.sql.transaction(cmds);
      return cmds.map((c, i) => c.map(results[i] ?? []));
    });
  }

  // ── Solo Postgres ──────────────────────────────────────────
  /** Tutte le chiavi che iniziano con prefix in una query sola, nel formato del backup. */
  async dump(prefix: string): Promise<Record<string, BackupEntry>> {
    const rows = await this.run<Row[]>({
      text: `select key, type, value,
          case when expires_at is null then null else greatest(1, round(extract(epoch from expires_at - now())))::int end as ttl
        from kv where ${live("kv")} and starts_with(key, $1) order by key`,
      params: [prefix],
      map: (r) => r,
    });
    const out: Record<string, BackupEntry> = {};
    for (const r of rows) {
      const type = r.type as KvType;
      const v = r.value;
      const value =
        type === "string" ? decode(v)
        : type === "hash" ? decodeValues(v as Record<string, unknown>)
        : type === "list" ? (v as unknown[]).map(decode)
        : type === "set" ? Object.keys(v as object).map(decode)
        : Object.entries(v as Record<string, number>)
            .sort(([am, as], [bm, bs]) => as - bs || (am < bm ? -1 : am > bm ? 1 : 0))
            .flatMap(([m, s]) => [decode(m), s]);
      out[r.key as string] = { type, value, ...(r.ttl != null ? { ttl: num(r.ttl) } : {}) };
    }
    return out;
  }

  /** Le righe vive così come sono (anche cifrate), a pagine in ordine di chiave: per copiarle in un altro database. */
  rows(after: string, limit: number): Promise<RawRow[]> {
    return this.run({
      text: `select key, type, value, expires_at from kv where ${live("kv")} and key > $1 order by key limit $2`,
      params: [after, limit],
      map: (rows) =>
        rows.map((r) => ({
          key: r.key as string,
          type: r.type as KvType,
          value: r.value,
          expires_at: r.expires_at == null ? null : new Date(r.expires_at as string | Date).toISOString(),
        })),
    });
  }

  /** Scrive le righe di rows() così come sono, sostituendo quelle con la stessa chiave. */
  load(rows: RawRow[]): Promise<number> {
    if (!rows.length) return Promise.resolve(0);
    return this.run({
      text: `insert into kv (key, type, value, expires_at)
          select key, type, value, expires_at
          from jsonb_to_recordset($1::jsonb) as r(key text, type text, value jsonb, expires_at timestamptz)
        on conflict (key) do update set type = excluded.type, value = excluded.value, expires_at = excluded.expires_at
        returning 1`,
      params: [JSON.stringify(rows)],
      map: (r) => r.length,
    });
  }

  /** Spazio occupato dal database, in byte (il piano gratuito di Neon ne dà 1 GB). */
  size(): Promise<number> {
    return this.run({ text: "select pg_database_size(current_database())::bigint as n", params: [], map: (rows) => num(rows[0]?.n) });
  }

  /** Toglie davvero chiavi scadute e contenitori vuoti (che già valgono come inesistenti). */
  purge(): Promise<number> {
    return this.run({
      text: `delete from kv where (expires_at is not null and expires_at <= now())
        or (type <> 'string' and (value = '{}'::jsonb or value = '[]'::jsonb)) returning 1`,
      params: [],
      map: (rows) => rows.length,
    });
  }
}
