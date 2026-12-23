import "server-only";
import { kv } from "./store";
import { newOnly, toImported, type ImportedMove, type Row, type Statement } from "./import-moves";
import type { Movement } from "./flows";

/**
 * I file della banca caricati a mano. Ogni importazione è una chiave a parte e non tocca l'archivio delle
 * banche: i doppioni si tolgono leggendo, e annullarla vuol dire cancellare la sua chiave.
 */
export type ImportInfo = { id: string; file: string; account: string; at: string; from: string; to: string; count: number };

const INDEX = "saldi:imports";
const dataKey = (id: string) => `saldi:import:${id}`;
const draftKey = (id: string) => `saldi:import-draft:${id}`;
export type Draft = { file: string; account: string; statement: Statement };

const validId = (id: string) => /^[\w-]{8,40}$/.test(id);

export async function listImports(): Promise<ImportInfo[]> {
  const all = await kv()?.hgetall<Record<string, ImportInfo>>(INDEX);
  return Object.values(all ?? {}).sort((a, b) => b.at.localeCompare(a.at));
}

/** Il file letto, da controllare prima di salvarlo: resta un'ora. */
export async function saveDraft(d: Draft): Promise<string> {
  const r = kv();
  if (!r) throw new Error("Storage non configurato");
  const id = crypto.randomUUID();
  await r.set(draftKey(id), d, { ex: 3600 });
  return id;
}

export async function getDraft(id: string): Promise<Draft | null> {
  return validId(id) ? ((await kv()?.get<Draft>(draftKey(id))) ?? null) : null;
}

export async function removeDraft(id: string): Promise<void> {
  if (validId(id)) await kv()?.del(draftKey(id));
}

/** `flip`: nel file le spese hanno il segno più (succede negli estratti delle carte). */
export async function confirmDraft(id: string, flip: boolean): Promise<ImportInfo> {
  const r = kv();
  const d = await getDraft(id);
  if (!r || !d) throw new Error("Il file caricato è scaduto: ricaricalo");
  const rows: Row[] = flip ? d.statement.rows.map((x) => ({ ...x, amount: -x.amount })) : d.statement.rows;
  const moves = toImported(rows, d.account);
  const dates = moves.map((m) => m.date).sort();
  const info: ImportInfo = { id, file: d.file, account: d.account, at: new Date().toISOString(), from: dates[0], to: dates.at(-1)!, count: moves.length };
  await r.set(dataKey(id), moves);
  await r.hset(INDEX, { [id]: info });
  await removeDraft(id);
  return info;
}

export async function removeImport(id: string): Promise<void> {
  const r = kv();
  if (!r || !validId(id)) return;
  await r.hdel(INDEX, id);
  await r.del(dataKey(id));
}

/** Gli importati tra `from` e `to` che la banca non ha già dato, ancora da classificare. */
export async function importedMoves(existing: Movement[], from: string, to: string, index?: ImportInfo[]): Promise<Movement[]> {
  const r = kv();
  const wanted = (index ?? (await listImports())).filter((i) => i.to >= from && i.from <= to);
  if (!r || !wanted.length) return [];
  const lists = await r.mget<(ImportedMove[] | null)[]>(...wanted.map((i) => dataKey(i.id)));
  return [...new Set(wanted.map((i) => i.account))].flatMap((account) => {
    const mine = wanted.flatMap((i, k) => (i.account === account ? (lists[k] ?? []) : []));
    return newOnly(existing.filter((m) => m.account === account), mine)
      .filter((m) => m.date >= from && m.date <= to)
      .map(({ text, ...m }): Movement => ({ ...m, account, kind: m.amount >= 0 ? "in" : "out", info: text ? { text } : {}, imported: true }));
  });
}
