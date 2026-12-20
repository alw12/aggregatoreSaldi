import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { PostgresKv, type Row, type Sql } from "@/lib/kv-postgres";
import { dataKeyFrom } from "@/lib/kv-crypto";
import { EncryptedKv } from "@/lib/kv-encrypted";
import { sameDatabase } from "@/lib/store";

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

const OLD = "postgresql://u:p@ep-old-thing-123-pooler.us-east-1.aws.neon.tech/neondb?sslmode=require";
const NEW = "postgresql://u:p@ep-new-thing-456-pooler.eu-central-1.aws.neon.tech/neondb?sslmode=require";
const dbOld = new PGlite();
const dbNew = new PGlite();
const byUrl: Record<string, PostgresKv> = {};
const env = { current: NEW as string | null, previous: OLD as string | null };

vi.mock("@/lib/store", async (orig) => {
  const real = await orig<typeof import("@/lib/store")>();
  return {
    ...real,
    databaseUrl: () => env.current,
    previousDatabaseUrl: () => env.previous,
    postgresAt: (url: string) => byUrl[url],
    postgres: () => (env.current ? byUrl[env.current] : null),
    upstash: () => null,
    plainKv: () => (env.current ? byUrl[env.current] : null),
    kv: () => (env.current ? byUrl[env.current] : null),
    dataKey: () => null,
  };
});
const { copyFromPrevious, regionOf, storageStatus, COPY_MARKER } = await import("@/lib/kv-maintenance");

beforeEach(async () => {
  await dbOld.exec("drop table if exists kv");
  await dbNew.exec("drop table if exists kv");
  byUrl[OLD] = pgKv(dbOld);
  byUrl[NEW] = pgKv(dbNew);
  env.current = NEW;
  env.previous = OLD;
});

describe("copia dal database di prima", () => {
  it("copia ogni riga com'è (anche cifrata, con la scadenza) e il vecchio vince sul nuovo", async () => {
    const old = byUrl[OLD];
    const key = dataKeyFrom(Buffer.alloc(32, 3).toString("base64"))!;
    const enc = new EncryptedKv(old, key, false);
    await enc.hset("saldi:manual", { a: { label: "Contanti", balance: 301 } });
    await old.set("saldi:plain", { x: 1 });
    await old.set("saldi:tmp", "v", { ex: 3600 });
    await old.set("saldi:gone", "v", { ex: 1 });
    await dbOld.exec("update kv set expires_at = now() - interval '1 second' where key = 'saldi:gone'");
    await old.zadd("saldi:z", { score: 2, member: "b" }, { score: 1, member: "a" });
    await old.rpush("saldi:l", "1", "2");
    for (let i = 0; i < 450; i++) await old.set(`saldi:many:${String(i).padStart(3, "0")}`, i); // più pagine
    await byUrl[NEW].set("saldi:plain", { x: "nuovo" });
    await byUrl[NEW].set("saldi:only-new", 5);

    const r = await copyFromPrevious();
    expect(r).toMatchObject({ from: "us-east-1", keys: 455 });

    const rawOld = (await dbOld.query("select key, type, value from kv where key <> 'saldi:gone' order by key")).rows;
    const rawNew = (await dbNew.query(`select key, type, value from kv where key not in ('saldi:only-new', '${COPY_MARKER}') order by key`)).rows;
    expect(rawNew).toEqual(rawOld);
    expect(JSON.stringify(rawNew)).not.toContain("Contanti");
    expect(await new EncryptedKv(byUrl[NEW], key, false).hgetall("saldi:manual")).toEqual({ a: { label: "Contanti", balance: 301 } });
    expect(await byUrl[NEW].ttl("saldi:tmp")).toBeGreaterThan(3500);
    expect(await byUrl[NEW].get("saldi:only-new")).toBe(5);
    expect(await byUrl[NEW].zrange("saldi:z", 0, -1)).toEqual(["a", "b"]);

    // Si può rifare, e la pagina Backup vede la copia
    expect((await copyFromPrevious()).keys).toBe(455);
    const st = await storageStatus();
    expect(st.previous).toMatchObject({ region: "us-east-1", copied: { keys: 455 } });
    expect(st.long?.region).toBe("eu-central-1");
  });

  it("senza database di prima non fa niente", async () => {
    env.previous = null;
    await expect(copyFromPrevious()).rejects.toThrow("precedente");
    expect((await storageStatus()).previous).toBeNull();
  });
});

describe("quale è il database di prima", () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });
  const set = (vars: Record<string, string | undefined>) => {
    for (const k of ["SALDI_DATABASE_URL", "DATABASE_URL", "SALDI_POSTGRES_URL", "POSTGRES_URL", "SALDI_PREVIOUS_DATABASE_URL"]) delete process.env[k];
    Object.assign(process.env, vars);
  };

  it("stesso database anche con e senza pooler", () => {
    expect(sameDatabase(OLD, OLD.replace("-pooler", ""))).toBe(true);
    expect(sameDatabase(OLD, NEW)).toBe(false);
    expect(regionOf(NEW)).toBe("eu-central-1");
    expect(regionOf("postgres://localhost/x")).toBeNull();
  });

  it("il vecchio è quello senza prefisso, quando c'è un nuovo col prefisso SALDI", async () => {
    const { previousDatabaseUrl: prev } = await vi.importActual<typeof import("@/lib/store")>("@/lib/store");
    set({ DATABASE_URL: OLD, POSTGRES_URL: OLD.replace("-pooler", "") });
    expect(prev()).toBeNull(); // un solo database
    set({ DATABASE_URL: OLD, SALDI_DATABASE_URL: NEW, SALDI_POSTGRES_URL: NEW.replace("-pooler", "") });
    expect(prev()).toBe(OLD);
    set({ SALDI_DATABASE_URL: NEW, POSTGRES_URL: NEW.replace("-pooler", "") });
    expect(prev()).toBeNull(); // lo stesso database
    set({ SALDI_DATABASE_URL: NEW, SALDI_PREVIOUS_DATABASE_URL: OLD });
    expect(prev()).toBe(OLD);
  });
});
