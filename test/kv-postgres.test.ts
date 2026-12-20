import { beforeEach, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { PostgresKv, globToRegex, type Row, type Sql } from "@/lib/kv-postgres";
import { exportAll, restoreAll } from "@/lib/backup";
import type { Kv } from "@/lib/kv-types";

// Un Postgres vero in memoria (PGlite): le stesse istruzioni SQL che girano su Neon
const pg = new PGlite();
const sql: Sql = {
  query: async (s) => (await pg.query<Row>(s.text, s.params)).rows,
  transaction: (ss) => pg.transaction(async (tx) => {
    const out: Row[][] = [];
    for (const s of ss) out.push((await tx.query<Row>(s.text, s.params)).rows);
    return out;
  }),
};
let kv: PostgresKv;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

beforeEach(async () => {
  await pg.exec("drop table if exists kv");
  kv = new PostgresKv(sql);
});

describe("stringhe", () => {
  it("salva e rilegge oggetti, numeri e testo", async () => {
    expect(await kv.get("saldi:x")).toBeNull();
    expect(await kv.set("saldi:x", { a: 1, b: [1, "due"] })).toBe("OK");
    expect(await kv.get("saldi:x")).toEqual({ a: 1, b: [1, "due"] });
    await kv.set("saldi:n", 42);
    expect(await kv.get("saldi:n")).toBe(42);
    await kv.set("saldi:s", "2026-12-20T10:00:00.000Z");
    expect(await kv.get<string>("saldi:s")).toBe("2026-12-20T10:00:00.000Z");
  });
  it("come Upstash: una stringa che è JSON torna valore, i numeri lunghi restano testo", async () => {
    await kv.set("saldi:j", JSON.stringify({ a: 1 }));
    expect(await kv.get("saldi:j")).toEqual({ a: 1 });
    await kv.set("saldi:big", "12345678901234567890");
    expect(await kv.get("saldi:big")).toBe("12345678901234567890");
  });
  it("nx scrive solo se la chiave non c'è, ex la fa scadere", async () => {
    expect(await kv.set("saldi:lock", 1, { nx: true, ex: 60 })).toBe("OK");
    expect(await kv.set("saldi:lock", 2, { nx: true, ex: 60 })).toBeNull();
    expect(await kv.get("saldi:lock")).toBe(1);
    const ttl = await kv.ttl("saldi:lock");
    expect(ttl).toBeGreaterThan(55);
    expect(ttl).toBeLessThanOrEqual(60);
    await kv.set("saldi:short", 1, { px: 30 });
    await sleep(60);
    expect(await kv.get("saldi:short")).toBeNull();
    expect(await kv.ttl("saldi:short")).toBe(-2);
    // Scaduta: nx la riscrive
    expect(await kv.set("saldi:short", 2, { nx: true })).toBe("OK");
    expect(await kv.ttl("saldi:short")).toBe(-1);
  });
  it("set senza ex toglie la scadenza", async () => {
    await kv.set("saldi:t", 1, { ex: 100 });
    await kv.set("saldi:t", 2);
    expect(await kv.ttl("saldi:t")).toBe(-1);
  });
  it("del, getdel, mget", async () => {
    await kv.set("saldi:a", 1);
    await kv.set("saldi:b", { x: 1 });
    expect(await kv.mget("saldi:a", "saldi:nope", "saldi:b")).toEqual([1, null, { x: 1 }]);
    expect(await kv.getdel("saldi:b")).toEqual({ x: 1 });
    expect(await kv.getdel("saldi:b")).toBeNull();
    expect(await kv.del("saldi:a", "saldi:nope")).toBe(1);
    expect(await kv.del()).toBe(0);
  });
  it("incr parte da 1 e tiene la scadenza", async () => {
    expect(await kv.incr("saldi:c")).toBe(1);
    expect(await kv.expire("saldi:c", 100)).toBe(1);
    expect(await kv.incr("saldi:c")).toBe(2);
    expect(await kv.ttl("saldi:c")).toBeGreaterThan(90);
    expect(await kv.expire("saldi:nope", 100)).toBe(0);
  });
  it("get su un hash è un errore, come in Redis", async () => {
    await kv.hset("saldi:h", { a: 1 });
    await expect(kv.get("saldi:h")).rejects.toThrow("WRONGTYPE");
  });
  it("incr in parallelo non perde conteggi", async () => {
    await Promise.all(Array.from({ length: 20 }, () => kv.incr("saldi:par")));
    expect(await kv.get("saldi:par")).toBe(20);
  });
});

describe("hash", () => {
  it("hset fonde i campi e conta quelli nuovi", async () => {
    expect(await kv.hgetall("saldi:h")).toBeNull();
    expect(await kv.hset("saldi:h", { a: 1, b: { x: "y" } })).toBe(2);
    expect(await kv.hset("saldi:h", { b: 2, c: "tre" })).toBe(1);
    expect(await kv.hgetall("saldi:h")).toEqual({ a: 1, b: 2, c: "tre" });
    expect(await kv.hget("saldi:h", "b")).toBe(2);
    expect(await kv.hget("saldi:h", "nope")).toBeNull();
    expect(await kv.hget("saldi:nope", "a")).toBeNull();
  });
  it("hdel toglie i campi e un hash vuoto non esiste più", async () => {
    await kv.hset("saldi:h", { a: 1, b: 2 });
    expect(await kv.hdel("saldi:h", "a", "a", "zzz")).toBe(1);
    expect(await kv.hgetall("saldi:h")).toEqual({ b: 2 });
    expect(await kv.hdel("saldi:h", "b")).toBe(1);
    expect(await kv.hgetall("saldi:h")).toBeNull();
    expect(await kv.type("saldi:h")).toBe("none");
    expect(await kv.keys("saldi:*")).toEqual([]);
    expect(await kv.hdel("saldi:nope", "a")).toBe(0);
  });
  it("hsetnx scrive solo un campo nuovo", async () => {
    expect(await kv.hsetnx("saldi:h", "a", { fp: 1 })).toBe(1);
    expect(await kv.hsetnx("saldi:h", "a", { fp: 2 })).toBe(0);
    expect(await kv.hsetnx("saldi:h", "b", 3)).toBe(1);
    expect(await kv.hgetall("saldi:h")).toEqual({ a: { fp: 1 }, b: 3 });
  });
  it("scritture in parallelo sullo stesso hash non si perdono", async () => {
    await Promise.all(Array.from({ length: 20 }, (_, i) => kv.hset("saldi:h", { [`f${i}`]: i })));
    expect(Object.keys((await kv.hgetall("saldi:h")) ?? {})).toHaveLength(20);
  });
});

describe("set, insiemi ordinati, liste", () => {
  it("sadd, srem, smembers", async () => {
    expect(await kv.sadd("saldi:s", "Amazon", "Netflix")).toBe(2);
    expect(await kv.sadd("saldi:s", "Amazon")).toBe(0);
    expect((await kv.smembers("saldi:s")).sort()).toEqual(["Amazon", "Netflix"]);
    expect(await kv.srem("saldi:s", "Amazon", "Boh")).toBe(1);
    expect(await kv.smembers("saldi:s")).toEqual(["Netflix"]);
    expect(await kv.smembers("saldi:nope")).toEqual([]);
  });
  it("zadd, zrange per punteggio e per posizione, zremrangebyscore", async () => {
    const p = (t: number) => ({ score: t, member: JSON.stringify({ t, v: t * 10 }) });
    expect(await kv.zadd("saldi:z", p(3), p(1), p(2))).toBe(3);
    expect(await kv.zrange("saldi:z", 2, "+inf", { byScore: true })).toEqual([{ t: 2, v: 20 }, { t: 3, v: 30 }]);
    expect(await kv.zrange("saldi:z", "(1", 2, { byScore: true })).toEqual([{ t: 2, v: 20 }]);
    expect(await kv.zrange("saldi:z", 0, -1, { withScores: true })).toEqual([{ t: 1, v: 10 }, 1, { t: 2, v: 20 }, 2, { t: 3, v: 30 }, 3]);
    expect(await kv.zrange("saldi:z", -1, -1)).toEqual([{ t: 3, v: 30 }]);
    expect(await kv.zremrangebyscore("saldi:z", 0, 2)).toBe(2);
    expect(await kv.zrange("saldi:z", 0, -1)).toEqual([{ t: 3, v: 30 }]);
    expect(await kv.zremrangebyscore("saldi:z", "-inf", "+inf")).toBe(1);
    expect(await kv.type("saldi:z")).toBe("none");
  });
  it("lpush, ltrim, lrange come il registro OAuth", async () => {
    for (const i of [1, 2, 3, 4, 5]) {
      await kv.lpush("saldi:log", { i });
      await kv.ltrim("saldi:log", 0, 2);
    }
    expect(await kv.lrange("saldi:log", 0, -1)).toEqual([{ i: 5 }, { i: 4 }, { i: 3 }]);
    expect(await kv.lrange("saldi:log", 0, 0)).toEqual([{ i: 5 }]);
    expect(await kv.lpush("saldi:l", "a", "b")).toBe(2);
    expect(await kv.rpush("saldi:l", "c")).toBe(3);
    expect(await kv.lrange("saldi:l", 0, -1)).toEqual(["b", "a", "c"]);
    expect(await kv.lrange("saldi:l", 5, 10)).toEqual([]);
  });
});

describe("chiavi", () => {
  it("keys e scan seguono i glob di Redis", async () => {
    for (const k of ["saldi:730:2025", "saldi:730:2026", "saldi:tx:a", "saldi:7x0", "altro:1"]) await kv.set(k, 1);
    expect(await kv.keys("saldi:730:*")).toEqual(["saldi:730:2025", "saldi:730:2026"]);
    expect(await kv.keys("saldi:7?0*")).toEqual(["saldi:730:2025", "saldi:730:2026", "saldi:7x0"]);
    const seen: string[] = [];
    let cursor: string | number = 0;
    do {
      const [next, batch]: [string, string[]] = await kv.scan(cursor, { match: "saldi:*", count: 2 });
      seen.push(...batch);
      cursor = next;
    } while (cursor !== "0");
    expect(seen.sort()).toEqual(["saldi:730:2025", "saldi:730:2026", "saldi:7x0", "saldi:tx:a"]);
  });
  it("i glob diventano regex senza caratteri speciali sfuggiti", () => {
    expect(globToRegex("saldi:*")).toBe("^saldi:.*$");
    expect(globToRegex("a.b?[!x]")).toBe("^a\\.b.[^x]$");
  });
  it("multi è tutto o niente", async () => {
    await kv.set("saldi:keep", 1);
    const tx = kv.multi();
    tx.set("saldi:keep", 2);
    tx.expire("saldi:keep", 1e308); // fuori dal range degli intervalli: Postgres rifiuta
    await expect(tx.exec()).rejects.toThrow();
    expect(await kv.get("saldi:keep")).toBe(1);
  });
  it("purge toglie scaduti e contenitori vuoti", async () => {
    await kv.set("saldi:gone", 1, { px: 1 });
    await kv.hset("saldi:h", { a: 1 });
    await kv.hdel("saldi:h", "a");
    await kv.set("saldi:stay", 1);
    await sleep(20);
    expect(await kv.purge()).toBe(2);
    expect((await pg.query("select key from kv")).rows).toEqual([{ key: "saldi:stay" }]);
  });
});

describe("backup e migrazione", () => {
  /** Uno Upstash finto con tutti i tipi: la migrazione lo legge con scan/type/get/… come farebbe col vero. */
  async function seed(r: Kv) {
    await r.hset("saldi:sessions", { s1: { sessionId: "s1", aspsp: { name: "BBVA" } } });
    await r.set("saldi:tx:a", [{ id: 1 }], { ex: 3600 });
    await r.set("saldi:cron:last", { at: "x" });
    await r.lpush("saldi:oauth:log", { tool: "a" }, { tool: "b" });
    await r.sadd("saldi:oneoff", "Amazon");
    await r.zadd("saldi:intraday", { score: 1, member: JSON.stringify({ v: 1 }) });
    await r.set("saldi:bal:lock:s1", 1, { ex: 60 }); // escluso dal backup
  }

  it("exportAll da Postgres (query sola) e per comandi danno lo stesso risultato", async () => {
    await seed(kv);
    const fast = await exportAll(kv);
    const generic = await exportAll({
      scan: kv.scan.bind(kv),
      type: kv.type.bind(kv),
      get: kv.get.bind(kv),
      hgetall: kv.hgetall.bind(kv),
      lrange: kv.lrange.bind(kv),
      smembers: kv.smembers.bind(kv),
      zrange: kv.zrange.bind(kv),
      ttl: kv.ttl.bind(kv),
    } as Kv);
    expect(Object.keys(fast.data)).toEqual(Object.keys(generic.data));
    for (const k of Object.keys(fast.data)) {
      const { ttl: a, ...fa } = fast.data[k];
      const { ttl: b, ...ga } = generic.data[k];
      expect(fa).toEqual(ga);
      expect(Math.abs((a ?? 0) - (b ?? 0))).toBeLessThanOrEqual(1);
    }
    expect(fast.data["saldi:bal:lock:s1"]).toBeUndefined();
    expect(fast.data["saldi:tx:a"].ttl).toBeGreaterThan(3500);
  });

  it("restoreAll a blocchi rimette tutto com'era", async () => {
    await seed(kv);
    const before = await exportAll(kv);
    await pg.exec("drop table kv");
    const fresh = new PostgresKv(sql);
    expect(await restoreAll(fresh, before, 2)).toBe(Object.keys(before.data).length);
    const after = await exportAll(fresh);
    expect(Object.keys(after.data)).toEqual(Object.keys(before.data));
    for (const k of Object.keys(before.data)) expect(after.data[k].value).toEqual(before.data[k].value);
    expect(await fresh.lrange("saldi:oauth:log", 0, -1)).toEqual([{ tool: "b" }, { tool: "a" }]);
    expect(await fresh.ttl("saldi:tx:a")).toBeGreaterThan(3500);
  });
});
