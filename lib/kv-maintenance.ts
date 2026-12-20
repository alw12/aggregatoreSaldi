import "server-only";
import { exportAll, restoreAll, type BackupEntry } from "./backup";
import { CRYPTO_MARKER, EncryptedKv, type CryptoMarker } from "./kv-encrypted";
import { isShortLived } from "./kv-routes";
import { dataKey, kv, plainKv, postgres, upstash } from "./store";
import type { Kv } from "./kv-types";

export type StorageStatus = {
  encryption: { on: boolean; keyId: string | null; done: CryptoMarker | null; error: string | null };
  long: { bytes: number | null; limit: number } | null;
  short: { keys: number | null } | null;
  /** Chiavi nell'archivio sbagliato (es. ancora su Redis dati a lungo termine): le sistema la riorganizzazione. */
  misplaced: number;
};

const NEON_FREE_BYTES = 1024 ** 3;

/** Lo stato per la pagina Backup: cifratura, spazio usato, chiavi da sistemare. Non lancia. */
export async function storageStatus(): Promise<StorageStatus> {
  const long = postgres();
  const redis = upstash();
  const short = redis as unknown as Kv | null;
  let keyId: string | null = null;
  let error: string | null = null;
  try {
    keyId = dataKey()?.id ?? null;
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }
  const [done, bytes, keys, misplaced] = await Promise.all([
    plainKv()?.get<CryptoMarker>(CRYPTO_MARKER).catch(() => null) ?? null,
    long?.size().catch(() => null) ?? null,
    redis?.dbsize().catch(() => null) ?? null,
    countMisplaced(long, short).catch(() => 0),
  ]);
  return {
    encryption: { on: keyId !== null, keyId, done: done?.keyId === keyId ? done : null, error },
    long: long ? { bytes, limit: NEON_FREE_BYTES } : null,
    short: short ? { keys } : null,
    misplaced,
  };
}

async function countMisplaced(long: Kv | null, short: Kv | null): Promise<number> {
  if (!long || !short) return 0;
  const [l, s] = await Promise.all([long.keys("saldi:*"), short.keys("saldi:*")]);
  return l.filter(isShortLived).length + s.filter((k) => !isShortLived(k)).length;
}

/** I contatori di incr devono restare numeri in chiaro: si ricreano da soli, non si spostano. */
/** Lo lasciava la copia da Redis a Postgres (dicembre 2026). */
const MIGRATED_MARKER = "saldi:migrated:redis";

const COUNTERS = [/^saldi:login:fail:/, /^saldi:oauth:reg-count$/];

/**
 * Mette ogni chiave nell'archivio giusto (Postgres a lungo termine, Redis a breve termine) e la
 * riscrive cifrata, se c'è SALDI_DATA_KEY. Poi cancella le copie rimaste nell'archivio sbagliato,
 * comprese quelle in chiaro su Redis dei dati passati a Postgres. Si può rifare: legge anche i
 * dati già cifrati.
 *
 * Su Postgres vale tutto (è dove l'app ha scritto dopo il passaggio) e vince su Redis.
 */
export async function reorganize(): Promise<{ keys: number; removed: number; encrypted: boolean }> {
  const long = postgres();
  const short = upstash() as unknown as Kv | null;
  const target = kv();
  if (!target || (!long && !short)) throw new Error("Storage non configurato");
  const key = dataKey();
  const readable = (s: Kv) => (key ? new EncryptedKv(s, key, true) : s);

  const data: Record<string, BackupEntry> = {};
  const keep = (k: string) => !COUNTERS.some((re) => re.test(k)) && k !== CRYPTO_MARKER;
  if (short) {
    // Dopo la copia su Postgres (segno saldi:migrated:redis), i dati a lungo termine rimasti su Redis
    // sono la vecchia copia: una chiave che c'è solo lì è stata cancellata dopo e non deve tornare.
    // Senza quel segno invece vanno portati su Postgres.
    const copied = long ? (await long.get(MIGRATED_MARKER).catch(() => null)) !== null : false;
    const fromRedis = await exportAll(readable(short));
    for (const [k, e] of Object.entries(fromRedis.data)) if (keep(k) && (!long || isShortLived(k) || !copied)) data[k] = e;
  }
  if (long) {
    // Su Postgres c'è la versione più recente di tutto (è dove l'app ha scritto dopo il passaggio)
    const fromPg = await exportAll(readable(long));
    for (const [k, e] of Object.entries(fromPg.data)) if (keep(k)) data[k] = e;
  }

  const keys = await restoreAll(target, { exportedAt: new Date().toISOString(), data }, 100);

  let removed = 0;
  if (long && short) {
    const [l, s] = await Promise.all([long.keys("saldi:*"), short.keys("saldi:*")]);
    const wrongL = l.filter(isShortLived);
    const wrongS = s.filter((k) => !isShortLived(k));
    for (let i = 0; i < wrongL.length; i += 200) removed += await long.del(...wrongL.slice(i, i + 200));
    for (let i = 0; i < wrongS.length; i += 200) removed += await short.del(...wrongS.slice(i, i + 200));
  }
  if (key) {
    const marker: CryptoMarker = { keyId: key.id, at: new Date().toISOString() };
    await plainKv()?.set(CRYPTO_MARKER, marker);
    if (target instanceof EncryptedKv) target.markClean();
  }
  return { keys, removed, encrypted: key !== null };
}
