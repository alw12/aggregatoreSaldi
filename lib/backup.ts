import "server-only";
import type { Redis } from "@upstash/redis";

export type BackupEntry = { type: "string" | "hash" | "list" | "set" | "zset"; value: unknown; ttl?: number };
export type Backup = { exportedAt: string; data: Record<string, BackupEntry> };

const TYPES = new Set(["string", "hash", "list", "set", "zset"]);
/** Lock, prezzi in cache e sfide delle passkey (5 minuti) si ricreano da soli: non servono nel backup. */
const SKIP = [/^saldi:bal:lock:/, /^saldi:px:/, /^saldi:passkey:ch:/];

/** Tutte le chiavi `saldi:*` con tipo, valore e scadenza (le cache dei movimenti ne hanno una). */
export async function exportAll(r: Redis): Promise<Backup> {
  const keys: string[] = [];
  let cursor: string | number = 0;
  do {
    const [next, batch]: [string | number, string[]] = await r.scan(cursor, { match: "saldi:*", count: 500 });
    keys.push(...batch.filter((k) => !SKIP.some((re) => re.test(k))));
    cursor = next;
  } while (String(cursor) !== "0");

  const data: Record<string, BackupEntry> = {};
  for (const key of keys.sort()) {
    const type = await r.type(key);
    let value: unknown;
    if (type === "string") value = await r.get(key);
    else if (type === "hash") value = await r.hgetall(key);
    else if (type === "list") value = await r.lrange(key, 0, -1);
    else if (type === "set") value = await r.smembers(key);
    else if (type === "zset") value = await r.zrange(key, 0, -1, { withScores: true });
    else continue;
    const ttl = await r.ttl(key);
    data[key] = { type, value, ...(ttl > 0 ? { ttl } : {}) };
  }
  return { exportedAt: new Date().toISOString(), data };
}

/** Controlla che il file sia un backup di Saldi prima di scrivere qualsiasi cosa. Lancia un errore leggibile. */
export function parseBackup(text: string): Backup {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("Il file non è un JSON valido");
  }
  const b = raw as Partial<Backup>;
  if (!b || typeof b.exportedAt !== "string" || !b.data || typeof b.data !== "object") throw new Error("Il file non è un backup di Saldi");
  for (const [key, e] of Object.entries(b.data)) {
    if (!key.startsWith("saldi:")) throw new Error(`Chiave non di Saldi: ${key}`);
    if (!e || !TYPES.has(e.type)) throw new Error(`Tipo non valido per ${key}`);
    const v = e.value;
    const ok =
      e.type === "string" ? v !== undefined
      : e.type === "hash" ? !!v && typeof v === "object" && !Array.isArray(v)
      : e.type === "zset" ? Array.isArray(v) && v.length % 2 === 0
      : Array.isArray(v);
    if (!ok) throw new Error(`Valore non valido per ${key}`);
    if (e.ttl !== undefined && !(Number.isInteger(e.ttl) && e.ttl > 0)) throw new Error(`Scadenza non valida per ${key}`);
  }
  return b as Backup;
}

/**
 * Riscrive ogni chiave del backup com'era (le chiavi assenti dal backup restano). Una transazione
 * sola: o va a buon fine tutto o niente.
 */
export async function restoreAll(r: Redis, b: Backup): Promise<number> {
  const tx = r.multi();
  const entries = Object.entries(b.data);
  for (const [key, e] of entries) {
    tx.del(key);
    const v = e.value as never;
    if (e.type === "string") tx.set(key, v);
    else if (e.type === "hash") {
      if (Object.keys(v).length) tx.hset(key, v);
    } else if (e.type === "list") {
      if ((v as unknown[]).length) tx.rpush(key, ...(v as unknown[]));
    } else if (e.type === "set") {
      const [first, ...rest] = v as unknown[];
      if (first !== undefined) tx.sadd(key, first, ...rest);
    } else {
      // zrange withScores: [membro, punteggio, membro, punteggio, …]
      const flat = v as unknown[];
      const members = [];
      for (let i = 0; i < flat.length; i += 2) members.push({ member: flat[i], score: Number(flat[i + 1]) });
      const [first, ...rest] = members;
      if (first) tx.zadd(key, first, ...rest);
    }
    if (e.ttl) tx.expire(key, e.ttl);
  }
  await tx.exec();
  return entries.length;
}

const LAST_KEY = "saldi:backup:last";
const EVERY_DAYS = 7;
const FILE = "saldi-backup.json";

/** Il backup automatico serve se è configurato e l'ultimo riuscito ha almeno 7 giorni (o non c'è). */
export function backupDue(last: string | null, today: string): boolean {
  if (!last) return true;
  return (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${last}T00:00:00Z`)) / 86_400_000 >= EVERY_DAYS;
}

/**
 * Backup settimanale su un repo GitHub privato: un commit che sovrascrive saldi-backup.json, così
 * lo storico dei commit tiene le versioni precedenti. Configurazione: BACKUP_GITHUB_REPO ("utente/repo")
 * e BACKUP_GITHUB_TOKEN (token fine-grained con Contents: read and write solo su quel repo).
 * Restituisce la data del backup fatto, null se non era dovuto o non è configurato.
 */
export async function backupToGitHub(r: Redis, today: string): Promise<string | null> {
  const repo = process.env.BACKUP_GITHUB_REPO;
  const token = process.env.BACKUP_GITHUB_TOKEN;
  if (!repo || !token) return null;
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error("BACKUP_GITHUB_REPO deve essere nella forma utente/repo");
  if (!backupDue(await r.get<string>(LAST_KEY), today)) return null;

  const url = `https://api.github.com/repos/${repo}/contents/${FILE}`;
  const headers = { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" };
  const current = await fetch(url, { headers, cache: "no-store" });
  if (!current.ok && current.status !== 404) throw new Error(`GitHub ${current.status} leggendo il backup precedente`);
  const sha = current.ok ? ((await current.json()) as { sha?: string }).sha : undefined;

  const content = Buffer.from(JSON.stringify(await exportAll(r), null, 1)).toString("base64");
  const res = await fetch(url, {
    method: "PUT",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ message: `Backup ${today}`, content, ...(sha ? { sha } : {}) }),
  });
  if (!res.ok) throw new Error(`GitHub ${res.status} salvando il backup`);
  await r.set(LAST_KEY, today);
  return today;
}
