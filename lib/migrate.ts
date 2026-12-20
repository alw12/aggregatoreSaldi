import "server-only";
import { exportAll, restoreAll } from "./backup";
import { postgres, upstash } from "./store";
import type { Kv } from "./kv-types";

const DONE_KEY = "saldi:migrated:redis";
export type MigrationDone = { at: string; keys: number };

/** La copia da Redis si può fare quando Saldi usa già Postgres e le variabili di Upstash ci sono ancora. */
export function canMigrate(): boolean {
  return postgres() !== null && upstash() !== null;
}

export async function lastMigration(): Promise<MigrationDone | null> {
  return (await postgres()?.get<MigrationDone>(DONE_KEY).catch(() => null)) ?? null;
}

/**
 * Copia tutte le chiavi `saldi:*` da Upstash Redis a Postgres, com'erano (scadenze comprese). Redis non
 * viene toccato. Le chiavi che esistono su entrambi prendono il valore di Redis; quelle solo su Postgres restano.
 */
export async function migrateFromRedis(): Promise<MigrationDone> {
  const to = postgres();
  const from = upstash();
  if (!to) throw new Error("Postgres non è configurato: collega prima il database al progetto");
  if (!from) throw new Error("Le variabili di Upstash Redis non ci sono più: niente da copiare");
  const backup = await exportAll(from as unknown as Kv);
  const keys = await restoreAll(to, backup, 200);
  const done: MigrationDone = { at: new Date().toISOString(), keys };
  await to.set(DONE_KEY, done);
  return done;
}
