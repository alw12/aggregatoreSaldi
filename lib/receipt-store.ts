import "server-only";
import { kv } from "./store";
import { removeDeadline, saveDeadline } from "./deadline-store";
import { deadlineIds, receiptDeadlines, type Receipt } from "./receipts";

const KEY = "saldi:receipts";
// Le foto a parte: l'elenco resta leggero, e non finiscono nei backup (vedi backup.ts)
const photoKey = (id: string) => `saldi:receipt-photo:${id}`;
const validId = (id: string) => /^[\w-]{8,40}$/.test(id);

export async function listReceipts(): Promise<Receipt[]> {
  const all = await kv()?.hgetall<Record<string, Receipt>>(KEY);
  return Object.values(all ?? {}).sort((a, b) => b.date.localeCompare(a.date));
}

/** Salva lo scontrino, la foto se è nuova (JPEG in base64), e rimette in pari i promemoria in Scadenze. */
export async function saveReceipt(rec: Receipt, photo: string | null, today: string): Promise<void> {
  const r = kv();
  if (!r) throw new Error("Storage non configurato");
  if (photo) await r.set(photoKey(rec.id), photo);
  await r.hset(KEY, { [rec.id]: rec });
  const wanted = receiptDeadlines(rec, today);
  await Promise.all([
    ...wanted.map(saveDeadline),
    ...deadlineIds(rec.id).filter((id) => !wanted.some((d) => d.id === id)).map(removeDeadline),
  ]);
}

export async function removeReceipt(id: string): Promise<void> {
  const r = kv();
  if (!r || !validId(id)) return;
  await Promise.all([r.hdel(KEY, id), r.del(photoKey(id)), ...deadlineIds(id).map(removeDeadline)]);
}

export async function receiptPhoto(id: string): Promise<Buffer | null> {
  const data = validId(id) ? await kv()?.get<string>(photoKey(id)) : null;
  return data ? Buffer.from(data, "base64") : null;
}
