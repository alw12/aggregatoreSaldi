import { beforeEach, describe, expect, it, vi } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { PostgresKv, type Row } from "@/lib/kv-postgres";
import { HotKv, hotPrefix } from "@/lib/kv-hot";
import { RoutedKv } from "@/lib/kv-routed";
import { isHot, isShortLived } from "@/lib/kv-routes";
import { EncryptedKv } from "@/lib/kv-encrypted";
import { dataKeyFrom } from "@/lib/kv-crypto";

const pgKv = (db: PGlite) =>
  new PostgresKv({
    query: async (s) => (await db.query<Row>(s.text, s.params)).rows,
    transaction: (ss) =>
      db.transaction(async (tx) => {
        const out: Row[][] = [];
        for (const s of ss) out.push((await tx.query<Row>(s.text, s.params)).rows);
        return out;
      }),
  });
const dbMain = new PGlite();
const dbRedis = new PGlite();
let main: PostgresKv;
let redis: PostgresKv;
let hot: HotKv;
beforeEach(async () => {
  await dbMain.exec("drop table if exists kv");
  await dbRedis.exec("drop table if exists kv");
  main = pgKv(dbMain);
  redis = pgKv(dbRedis);
  hot = new HotKv(main, redis, (k) => isHot(k), "hot:t:");
});

describe("copie su Redis dei dati di ogni giorno", () => {
  it("quali: quelli di ogni apertura sì, quelli rari e quelli che scadono no", () => {
    for (const k of ["saldi:sessions", "saldi:bal:abc", "saldi:bal:refreshAt", "saldi:budget", "saldi:history", "saldi:txa:u:2026", "saldi:txa:u:2025"]) expect(isHot(k, 2026), k).toBe(true);
    for (const k of ["saldi:txa:u:2024", "saldi:txa:deep:u", "saldi:payslips", "saldi:payslip-pdf:2026-01", "saldi:receipt-photo:1", "saldi:profile:photo", "saldi:passkeys", "saldi:bal:lock:x", "saldi:tx:u"])
      expect(isHot(k, 2026), k).toBe(false);
  });
  it("la seconda lettura non tocca Postgres, anche per i valori assenti", async () => {
    await main.set("saldi:budget", { goal: 300 });
    await main.hset("saldi:cards", { a: { n: 1 } });
    await main.sadd("saldi:tags:oneoff", "x");
    const read = async () => [
      await hot.get("saldi:budget"),
      await hot.hgetall("saldi:cards"),
      await hot.hget("saldi:cards", "a"),
      await hot.hget("saldi:cards", "zz"),
      await hot.smembers("saldi:tags:oneoff"),
      await hot.get("saldi:forecast"),
      await hot.mget("saldi:bal:a", "saldi:budget"),
    ];
    const first = await read();
    expect(first).toEqual([{ goal: 300 }, { a: { n: 1 } }, { n: 1 }, null, ["x"], null, [null, { goal: 300 }]]);
    const spies = (["get", "hgetall", "hget", "smembers", "mget"] as const).map((m) => vi.spyOn(main, m));
    expect(await read()).toEqual(first);
    for (const s of spies) expect(s).not.toHaveBeenCalled();
  });
  it("dopo una scrittura si legge il valore nuovo, anche con multi", async () => {
    await hot.set("saldi:budget", { goal: 1 });
    expect(await hot.get("saldi:budget")).toEqual({ goal: 1 });
    await hot.set("saldi:budget", { goal: 2 });
    expect(await hot.get("saldi:budget")).toEqual({ goal: 2 });
    await hot.hset("saldi:cards", { a: 1, b: 2 });
    await hot.hgetall("saldi:cards");
    await hot.multi().hdel("saldi:cards", "a").set("saldi:budget", { goal: 3 }).exec();
    expect(await hot.hgetall("saldi:cards")).toEqual({ b: 2 });
    expect(await hot.mget("saldi:budget")).toEqual([{ goal: 3 }]);
    await hot.del("saldi:budget");
    expect(await hot.get("saldi:budget")).toBeNull();
  });
  it("chi stava già leggendo il valore vecchio non lo salva sopra a quello nuovo", async () => {
    await main.set("saldi:budget", { goal: 1 });
    const real = main.get.bind(main);
    let release = () => {};
    const gate = new Promise<void>((r) => (release = r));
    let started = () => {};
    const reading = new Promise<void>((r) => (started = r));
    vi.spyOn(main, "get").mockImplementationOnce(async (k: string) => {
      const v = await real(k);
      started();
      await gate;
      return v as never;
    });
    const slow = hot.get("saldi:budget");
    await reading;
    await hot.set("saldi:budget", { goal: 2 });
    release();
    await slow;
    expect(await hot.get("saldi:budget")).toEqual({ goal: 2 });
  });
  it("con Redis giù legge e scrive su Postgres", async () => {
    const down = new Proxy({}, { get: () => async () => { throw new Error("giù"); } }) as never;
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const h = new HotKv(main, down, (k) => isHot(k), "hot:t:");
    await h.set("saldi:budget", { goal: 5 });
    expect(await h.get("saldi:budget")).toEqual({ goal: 5 });
    expect(await h.mget("saldi:budget")).toEqual([{ goal: 5 }]);
    err.mockRestore();
  });
  it("su Redis arriva solo testo cifrato, e le copie non compaiono tra le chiavi", async () => {
    const e = new EncryptedKv(new RoutedKv(hot, redis, isShortLived), dataKeyFrom(Buffer.alloc(32, 7).toString("base64"))!, false);
    await e.hset("saldi:credits", { "Mario Rossi": { why: "cena-segreta" } });
    await e.hset("saldi:cards", { visa: { name: "carta-segreta" } });
    await redis.del("hot:t:saldi:cards", "hot:t:saldi:credits"); // passati i secondi del segnaposto
    for (let i = 0; i < 2; i++) {
      expect(await e.hgetall("saldi:credits")).toEqual({ "Mario Rossi": { why: "cena-segreta" } });
      expect(await e.hget("saldi:cards", "visa")).toEqual({ name: "carta-segreta" });
    }
    const raw = JSON.stringify((await dbRedis.query("select key, value from kv")).rows);
    expect(raw).toContain("hot:t:saldi:credits");
    expect(raw).not.toMatch(/segreta|Mario|visa/);
    expect(await e.keys("saldi:*")).toEqual(["saldi:cards", "saldi:credits"]);
  });
  it("un database nuovo non usa le copie di quello vecchio", () => {
    expect(hotPrefix("postgres://a/x")).not.toBe(hotPrefix("postgres://b/x"));
    expect(hotPrefix("postgres://utente:segreto@a/x")).not.toContain("segreto");
  });
});
