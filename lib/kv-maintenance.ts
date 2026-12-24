import "server-only";
import { exportAll, restoreAll, type BackupEntry } from "./backup";
import { CRYPTO_MARKER, EncryptedKv, type CryptoMarker } from "./kv-encrypted";
import { hotPrefix } from "./kv-hot";
import { isShortLived } from "./kv-routes";
import { databaseUrl, dataKey, kv, plainKv, postgres, postgresAt, previousDatabaseUrl, upstash } from "./store";
import type { Kv } from "./kv-types";

export type StorageStatus = {
  encryption: { on: boolean; keyId: string | null; done: CryptoMarker | null; error: string | null };
  long: { bytes: number | null; limit: number; region: string | null } | null;
  short: { keys: number | null } | null;
  /** Chiavi nell'archivio sbagliato (es. ancora su Redis dati a lungo termine): le sistema la riorganizzazione. */
  misplaced: number;
  /** Il database di prima, se ne è stato collegato uno nuovo (es. in UE): da copiare e poi eliminare. */
  previous: { region: string | null; copied: CopyMarker | null } | null;
};

/** Lo lascia nel database nuovo copyFromPrevious(). */
export const COPY_MARKER = "saldi:migrated:neon";
export type CopyMarker = { from: string | null; keys: number; at: string };

/** La regione AWS nel nome dell'host di Neon (es. eu-central-1), se si riconosce. */
export function regionOf(url: string | null): string | null {
  if (!url) return null;
  try {
    return /\.([a-z]{2}-[a-z]+-\d)\./.exec(new URL(url).hostname)?.[1] ?? null;
  } catch {
    return null;
  }
}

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
  const prevUrl = previousDatabaseUrl();
  const [done, bytes, keys, misplaced, copied] = await Promise.all([
    plainKv()?.get<CryptoMarker>(CRYPTO_MARKER).catch(() => null) ?? null,
    long?.size().catch(() => null) ?? null,
    redis?.dbsize().catch(() => null) ?? null,
    countMisplaced(long, short).catch(() => 0),
    prevUrl ? (long?.get<CopyMarker>(COPY_MARKER).catch(() => null) ?? null) : null,
  ]);
  return {
    encryption: { on: keyId !== null, keyId, done: done?.keyId === keyId ? done : null, error },
    long: long ? { bytes, limit: NEON_FREE_BYTES, region: regionOf(databaseUrl()) } : null,
    short: short ? { keys } : null,
    misplaced,
    previous: prevUrl ? { region: regionOf(prevUrl), copied } : null,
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
  // I segni di manutenzione restano in chiaro dove sono: li legge l'app direttamente dall'archivio
  const markers = [CRYPTO_MARKER, MIGRATED_MARKER, COPY_MARKER];
  const keep = (k: string) => !COUNTERS.some((re) => re.test(k)) && !markers.includes(k);
  if (short) {
    // Dopo la copia su Postgres (segno saldi:migrated:redis), i dati a lungo termine rimasti su Redis
    // sono la vecchia copia: una chiave che c'è solo lì è stata cancellata dopo e non deve tornare.
    // Senza quel segno invece vanno portati su Postgres.
    const copied = long ? (await long.get(MIGRATED_MARKER).catch(() => null)) !== null : false;
    const fromRedis = await exportAll(readable(short), true);
    for (const [k, e] of Object.entries(fromRedis.data)) if (keep(k) && (!long || isShortLived(k) || !copied)) data[k] = e;
  }
  if (long) {
    // Su Postgres c'è la versione più recente di tutto (è dove l'app ha scritto dopo il passaggio)
    const fromPg = await exportAll(readable(long), true);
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

const COPY_PAGE = 200;

/**
 * Copia tutto dal database di prima (previousDatabaseUrl) a quello in uso, riga per riga così com'è:
 * i dati cifrati restano cifrati con la stessa chiave, quelli in chiaro restano in chiaro (li cifra poi
 * la riorganizzazione). Le chiavi che ci sono in tutti e due prendono il valore di prima; quelle
 * scritte solo nel nuovo restano. Si può rifare.
 */
export async function copyFromPrevious(): Promise<CopyMarker> {
  const from = previousDatabaseUrl();
  const to = databaseUrl();
  if (!from || !to) throw new Error("Non c'è un database precedente da copiare");
  const src = postgresAt(from);
  const dst = postgresAt(to);
  let after = "";
  let keys = 0;
  for (;;) {
    const rows = await src.rows(after, COPY_PAGE);
    if (!rows.length) break;
    keys += await dst.load(rows.filter((r) => r.key !== COPY_MARKER));
    after = rows[rows.length - 1].key;
    if (rows.length < COPY_PAGE) break;
  }
  const marker: CopyMarker = { from: regionOf(from), keys, at: new Date().toISOString() };
  await dst.set(COPY_MARKER, marker);
  // La copia scrive direttamente su Postgres: le copie su Redis lette finora non valgono più
  const redis = upstash() as unknown as Kv | null;
  const copies = redis ? await redis.keys(`${hotPrefix(to)}*`) : [];
  if (copies.length) await redis?.del(...copies);
  return marker;
}
