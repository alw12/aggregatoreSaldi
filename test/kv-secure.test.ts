import { beforeEach, describe, expect, it, vi } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { PostgresKv, type Row, type Sql } from "@/lib/kv-postgres";
import { dataKeyFrom, isSealed, open, openName, pseudonym, seal, sealName } from "@/lib/kv-crypto";
import { CRYPTO_MARKER, EncryptedKv } from "@/lib/kv-encrypted";
import { RoutedKv } from "@/lib/kv-routed";
import { isShortLived } from "@/lib/kv-routes";
import type { Kv } from "@/lib/kv-types";
import { parseBackup, sealBackup } from "@/lib/backup";

const KEY = dataKeyFrom(Buffer.alloc(32, 7).toString("base64"))!;
const OTHER = dataKeyFrom(Buffer.alloc(32, 9).toString("base64"))!;

// Due Postgres in memoria: uno fa da Neon (lungo termine), l'altro da Redis (breve termine)
function pgKv(db: PGlite): PostgresKv {
  const sql: Sql = {
    query: async (s) => (await db.query<Row>(s.text, s.params)).rows,
    transaction: (ss) =>
      db.transaction(async (tx) => {
        const out: Row[][] = [];
        for (const s of ss) out.push((await tx.query<Row>(s.text, s.params)).rows);
        return out;
      }),
  };
  return new PostgresKv(sql);
}
const dbLong = new PGlite();
const dbShort = new PGlite();
let long: PostgresKv;
let short: PostgresKv;
/** Tutto quello che c'è davvero nella tabella, per controllare che non resti niente in chiaro. */
const rawText = async (db: PGlite) => JSON.stringify((await db.query("select key, value from kv order by key")).rows);
const rawKeys = async (db: PGlite) => (await db.query<{ key: string }>("select key from kv order by key")).rows.map((r) => r.key);

const stores = { long: null as Kv | null, short: null as Kv | null, kv: null as Kv | null, key: KEY as typeof KEY | null };
vi.mock("@/lib/store", () => ({
  postgres: () => stores.long,
  upstash: () => stores.short,
  kv: () => stores.kv,
  plainKv: () => (stores.long && stores.short ? new RoutedKv(stores.long, stores.short, isShortLived) : stores.long),
  dataKey: () => stores.key,
}));
const { reorganize } = await import("@/lib/kv-maintenance");

beforeEach(async () => {
  await dbLong.exec("drop table if exists kv");
  await dbShort.exec("drop table if exists kv");
  long = pgKv(dbLong);
  short = pgKv(dbShort);
});

describe("cifratura", () => {
  it("valori: IV casuale, legati alla chiave in cui stanno", () => {
    const a = seal(KEY, { iban: "IT60X0542811101000000123456" }, "saldi:x");
    const b = seal(KEY, { iban: "IT60X0542811101000000123456" }, "saldi:x");
    expect(a).not.toBe(b);
    expect(a).not.toContain("IT60");
    expect(isSealed(a)).toBe(true);
    expect(open(KEY, a, "saldi:x")).toEqual({ iban: "IT60X0542811101000000123456" });
    expect(() => open(KEY, a, "saldi:y")).toThrow(); // copiato sotto un'altra chiave
    expect(() => open(OTHER, a, "saldi:x")).toThrow(); // chiave sbagliata
    const tampered = a.slice(0, -3) + (a.endsWith("A") ? "BBB" : "AAA");
    expect(() => open(KEY, tampered, "saldi:x")).toThrow();
  });
  it("nomi: deterministici per chiave, diversi fra chiavi", () => {
    const a = sealName(KEY, "Mario Rossi", "saldi:credits");
    expect(sealName(KEY, "Mario Rossi", "saldi:credits")).toBe(a);
    expect(sealName(KEY, "Mario Rossi", "saldi:tags")).not.toBe(a);
    expect(openName(KEY, a, "saldi:credits")).toBe("Mario Rossi");
    expect(() => openName(KEY, a, "saldi:tags")).toThrow();
  });
  it("la chiave deve essere di 32 byte", () => {
    expect(dataKeyFrom(undefined)).toBeNull();
    expect(() => dataKeyFrom("corta")).toThrow("troppo corta");
    const pass = dataKeyFrom("una-password-casuale-lunga-dal-gestore-42!");
    expect(pass?.id).toBe(dataKeyFrom("una-password-casuale-lunga-dal-gestore-42!")?.id);
    expect(pass?.id).not.toBe(KEY.id);
    expect(KEY.id).toMatch(/^[0-9a-f]{12}$/);
    expect(KEY.id).not.toBe(OTHER.id);
  });
  it("l'IP dei tentativi di accesso diventa un'impronta", () => {
    expect(pseudonym("s", "93.44.1.2")).toBe(pseudonym("s", "93.44.1.2"));
    expect(pseudonym("s", "93.44.1.2")).not.toContain("93");
    expect(pseudonym("t", "93.44.1.2")).not.toBe(pseudonym("s", "93.44.1.2"));
  });
  it("backup cifrato: si riapre solo con la stessa chiave", () => {
    const b = { exportedAt: "2026-12-20T00:00:00Z", data: { "saldi:budget": { type: "string" as const, value: { goal: 300 } } } };
    const text = JSON.stringify(sealBackup(b, KEY));
    expect(text).not.toContain("goal");
    expect(parseBackup(text, KEY).data["saldi:budget"].value).toEqual({ goal: 300 });
    expect(() => parseBackup(text, null)).toThrow("serve SALDI_DATA_KEY");
    expect(() => parseBackup(text, OTHER)).toThrow("altra chiave");
  });
});

describe("archivio cifrato", () => {
  it("tutti i comandi funzionano e in tabella non resta niente in chiaro", async () => {
    const e = new EncryptedKv(long, KEY, false);
    await e.set("saldi:budget", { goal: 300, note: "segreto-budget" });
    await e.hset("saldi:credits", { "Mario Rossi": { amount: 50, why: "cena-segreta" } });
    await e.hset("saldi:catrules", { netflix: "abbonamenti" });
    await e.sadd("saldi:tags:oneoff", "Amazon-segreto");
    await e.zadd("saldi:intraday", { score: 1, member: JSON.stringify({ v: 12345.67 }) });
    await e.lpush("saldi:oauth:log", { tool: "riepilogo-segreto" });
    await e.set("saldi:tx:a", [{ party: "Esselunga-segreta" }], { ex: 3600 });

    expect(await e.get("saldi:budget")).toEqual({ goal: 300, note: "segreto-budget" });
    expect(await e.hget("saldi:credits", "Mario Rossi")).toEqual({ amount: 50, why: "cena-segreta" });
    expect(await e.hgetall("saldi:credits")).toEqual({ "Mario Rossi": { amount: 50, why: "cena-segreta" } });
    expect(await e.hsetnx("saldi:credits", "Mario Rossi", 1)).toBe(0);
    expect(await e.hsetnx("saldi:credits", "Luca", 1)).toBe(1);
    expect(await e.hdel("saldi:credits", "Luca")).toBe(1);
    expect(await e.smembers("saldi:tags:oneoff")).toEqual(["Amazon-segreto"]);
    expect(await e.zrange("saldi:intraday", 0, -1)).toEqual([{ v: 12345.67 }]);
    expect(await e.zrange("saldi:intraday", 0, -1, { withScores: true })).toEqual([{ v: 12345.67 }, 1]);
    expect(await e.lrange("saldi:oauth:log", 0, -1)).toEqual([{ tool: "riepilogo-segreto" }]);
    expect(await e.mget("saldi:budget", "saldi:nope")).toEqual([{ goal: 300, note: "segreto-budget" }, null]);
    expect(await e.ttl("saldi:tx:a")).toBeGreaterThan(3500);
    expect(await e.getdel("saldi:tx:a")).toEqual([{ party: "Esselunga-segreta" }]);
    expect(await e.incr("saldi:oauth:reg-count")).toBe(1); // i contatori restano numeri

    const raw = await rawText(dbLong);
    for (const secret of ["segreto", "Mario", "cena", "netflix", "abbonamenti", "Amazon", "12345", "riepilogo", "Esselunga"])
      expect(raw).not.toContain(secret);
  });

  it("multi scrive cifrato", async () => {
    const e = new EncryptedKv(long, KEY, false);
    const tx = e.multi();
    tx.del("saldi:h");
    tx.hset("saldi:h", { campo: "valore-segreto" });
    tx.rpush("saldi:l", "uno", "due");
    await tx.exec();
    expect(await e.hgetall("saldi:h")).toEqual({ campo: "valore-segreto" });
    expect(await e.lrange("saldi:l", 0, -1)).toEqual(["uno", "due"]);
    expect(await rawText(dbLong)).not.toContain("segreto");
  });

  it("legge i dati di prima della cifratura e li sostituisce quando li riscrive", async () => {
    // Scritti in chiaro, come prima di SALDI_DATA_KEY
    await long.set("saldi:budget", { goal: 100 });
    await long.hset("saldi:tg:sent", { m1: { fp: "a" }, m2: { fp: "b" } });
    await long.sadd("saldi:tags:oneoff", "Vecchio");
    const e = new EncryptedKv(long, KEY); // nessun segno di cifratura: modalità mista
    expect(await e.get("saldi:budget")).toEqual({ goal: 100 });
    expect(await e.hget("saldi:tg:sent", "m1")).toEqual({ fp: "a" });
    expect(await e.hsetnx("saldi:tg:sent", "m1", { fp: "x" })).toBe(0); // già mandato: niente doppioni
    await e.hset("saldi:tg:sent", { m2: { fp: "nuovo" } });
    expect(await long.hget("saldi:tg:sent", "m2")).toBeNull(); // la copia in chiaro è andata
    expect(await e.hgetall("saldi:tg:sent")).toEqual({ m1: { fp: "a" }, m2: { fp: "nuovo" } });
    expect(await e.hdel("saldi:tg:sent", "m1")).toBeGreaterThan(0);
    expect(await e.hgetall("saldi:tg:sent")).toEqual({ m2: { fp: "nuovo" } });
    expect(await e.smembers("saldi:tags:oneoff")).toEqual(["Vecchio"]);
  });

  it("con un'altra chiave lo dice invece di restituire dati sbagliati", async () => {
    await new EncryptedKv(long, KEY, false).set("saldi:budget", { goal: 1 });
    await expect(new EncryptedKv(long, OTHER, false).get("saldi:budget")).rejects.toThrow("SALDI_DATA_KEY");
  });
});

describe("Postgres + Redis", () => {
  it("ogni chiave va in un archivio solo", async () => {
    const r = new RoutedKv(long, short, isShortLived);
    await r.set("saldi:budget", { goal: 1 });
    await r.set("saldi:tx:acc", [1], { ex: 60 });
    await r.set("saldi:txa:acc:2026", [2]);
    await r.set("saldi:tg:salary:2026-12", 1, { nx: true, ex: 100 });
    await r.zadd("saldi:intraday", { score: 1, member: "p" });
    expect(await rawKeys(dbLong)).toEqual(["saldi:budget", "saldi:txa:acc:2026"]);
    expect(await rawKeys(dbShort)).toEqual(["saldi:intraday", "saldi:tg:salary:2026-12", "saldi:tx:acc"]);
    expect(await r.mget("saldi:tx:acc", "saldi:budget", "saldi:nope")).toEqual([[1], { goal: 1 }, null]);
    expect(await r.keys("saldi:tx*")).toEqual(["saldi:tx:acc", "saldi:txa:acc:2026"]);
    expect(await r.del("saldi:tx:acc", "saldi:budget")).toBe(2);
    const tx = r.multi();
    tx.set("saldi:goals", 1);
    tx.set("saldi:px:VWCE", 2);
    expect(await tx.exec()).toEqual(["OK", "OK"]);
    expect(await long.get("saldi:goals")).toBe(1);
    expect(await short.get("saldi:px:VWCE")).toBe(2);
  });
  it("le chiavi temporanee sono riconosciute, quelle durature no", () => {
    for (const k of ["saldi:tx:abc", "saldi:bal:lock:s", "saldi:oauth:rt:x", "saldi:tg:code", "saldi:tg:nospend:2026-12-20", "saldi:intraday", "saldi:login:fail:x"])
      expect(isShortLived(k), k).toBe(true);
    for (const k of ["saldi:txa:abc:2026", "saldi:bal:s1", "saldi:oauth:grants", "saldi:oauth:client:x", "saldi:tg:chat", "saldi:tg:sent", "saldi:sessions", "saldi:payslip-pdf:2026-11"])
      expect(isShortLived(k), k).toBe(false);
  });
});

describe("riorganizzazione", () => {
  it("sposta, cifra, toglie le copie vecchie e si può rifare", async () => {
    // Situazione di oggi: tutto in chiaro su Postgres; su Redis la vecchia copia di prima del passaggio
    await long.set("saldi:budget", { goal: 300 }); // valore nuovo
    await long.hset("saldi:credits", { Mario: { amount: 50 } });
    await long.set("saldi:tx:acc", [{ party: "Esselunga" }], { ex: 3600 }); // breve termine finito su Postgres
    await long.zadd("saldi:intraday", { score: 2, member: JSON.stringify({ v: 2 }) });
    await long.incr("saldi:login:fail:abc");
    await long.set("saldi:migrated:redis", { at: "2026-12-20", keys: 59 });
    await short.set("saldi:budget", { goal: 100 }); // vecchio: non deve tornare
    await short.set("saldi:deleted-since", { x: 1 }); // cancellato da Postgres dopo il passaggio: non deve tornare
    await short.set("saldi:tg:salary:2026-11", "2026-11-27", { ex: 1000 }); // solo su Redis, breve termine: resta
    await short.zadd("saldi:intraday", { score: 1, member: JSON.stringify({ v: 1 }) }); // più vecchio di quello su Postgres

    stores.long = long;
    stores.short = short;
    stores.key = KEY;
    const target = new EncryptedKv(new RoutedKv(long, short, isShortLived), KEY);
    stores.kv = target;

    const r = await reorganize();
    expect(r.encrypted).toBe(true);
    expect(await rawKeys(dbLong)).toEqual(["saldi:budget", "saldi:credits", CRYPTO_MARKER, "saldi:migrated:redis"]);
    expect(await rawKeys(dbShort)).toEqual(["saldi:intraday", "saldi:tg:salary:2026-11", "saldi:tx:acc"]);
    for (const secret of ["Mario", "Esselunga", "goal", "2026-11-27"]) {
      expect(await rawText(dbLong)).not.toContain(secret);
      expect(await rawText(dbShort)).not.toContain(secret);
    }
    expect(await target.get("saldi:budget")).toEqual({ goal: 300 });
    expect(await target.hgetall("saldi:credits")).toEqual({ Mario: { amount: 50 } });
    expect(await target.get("saldi:tx:acc")).toEqual([{ party: "Esselunga" }]);
    expect(await target.ttl("saldi:tx:acc")).toBeGreaterThan(3500);
    expect(await target.zrange("saldi:intraday", 0, -1)).toEqual([{ v: 2 }]);
    expect(await target.get("saldi:tg:salary:2026-11")).toBe("2026-11-27");
    expect(await target.get("saldi:deleted-since")).toBeNull();

    // Seconda volta: stessi dati, ancora cifrati
    await reorganize();
    expect(await target.get("saldi:budget")).toEqual({ goal: 300 });
    expect(await target.hgetall("saldi:credits")).toEqual({ Mario: { amount: 50 } });
    expect(await rawText(dbLong)).not.toContain("Mario");
  });

  it("senza chiave sposta soltanto (e senza la copia fatta, i dati di Redis vanno su Postgres)", async () => {
    await long.set("saldi:px:VWCE", 100, { ex: 120 });
    await short.set("saldi:budget", { goal: 1 });
    stores.long = long;
    stores.short = short;
    stores.key = null;
    stores.kv = new RoutedKv(long, short, isShortLived);
    const r = await reorganize();
    expect(r.encrypted).toBe(false);
    expect(await rawKeys(dbLong)).toEqual(["saldi:budget"]); // il prezzo in cache non si copia: si ricrea
    expect(await rawKeys(dbShort)).toEqual([]);
    expect(await long.get("saldi:budget")).toEqual({ goal: 1 });
  });
});
