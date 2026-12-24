import "server-only";
import { kv } from "./store";
import type { Movement } from "./flows";
import { canonicalTag, cleanTag, entryFor, MAX_TAGS_PER_MOVE, resolveTags, sameTag, type TagEntry, type TagStore } from "./tags";

/** Etichette dei movimenti: id del movimento → etichette e impronta. */
const KEY = "saldi:tags";

export async function loadTagStore(): Promise<TagStore> {
  const r = kv();
  if (!r) return {};
  return (await r.hgetall<TagStore>(KEY)) ?? {};
}

/** Le etichette di ogni movimento di `moves` (id → etichette). */
export async function loadTags(moves: Movement[]): Promise<Map<string, string[]>> {
  return resolveTags(moves, await loadTagStore().catch(() => ({})));
}

/** Tutte le etichette usate, in ordine alfabetico. */
export function allTagNames(store: TagStore): string[] {
  const names: string[] = [];
  for (const e of Object.values(store)) for (const t of e?.tags ?? []) if (!names.some((n) => sameTag(n, t))) names.push(t);
  return names.sort((a, b) => a.localeCompare(b, "it"));
}

/** Aggiunge un'etichetta al movimento (scritta come quella già usata, se c'è). Restituisce il nome salvato. */
export async function addTag(m: Movement, tag: string): Promise<string> {
  const r = kv();
  if (!r) throw new Error("Storage non configurato");
  const store = await loadTagStore();
  const name = canonicalTag(tag, allTagNames(store));
  if (!name) throw new Error("Scrivi il nome dell'etichetta");
  const current = resolveTags([m], store).get(m.id) ?? [];
  if (current.some((t) => sameTag(t, name))) return name;
  if (current.length >= MAX_TAGS_PER_MOVE) throw new Error(`Al massimo ${MAX_TAGS_PER_MOVE} etichette per movimento`);
  await r.hset(KEY, { [m.id]: entryFor(m, [...current, name]) });
  // Se l'etichetta era salvata con l'id vecchio (movimento in attesa), quella voce non serve più
  for (const [id, e] of Object.entries(store)) if (id !== m.id && e.fp === entryFor(m, []).fp && e.tags.every((t) => current.includes(t))) await r.hdel(KEY, id);
  return name;
}

/** Aggiunge la stessa etichetta a più movimenti in una volta (modalità viaggio). Restituisce quanti cambiano. */
export async function addTagMany(moves: Movement[], tag: string): Promise<number> {
  const r = kv();
  if (!r || !moves.length) return 0;
  const store = await loadTagStore();
  const name = canonicalTag(tag, allTagNames(store));
  if (!name) return 0;
  const current = resolveTags(moves, store);
  const writes: Record<string, TagEntry> = {};
  for (const m of moves) {
    const tags = current.get(m.id) ?? [];
    if (tags.some((t) => sameTag(t, name)) || tags.length >= MAX_TAGS_PER_MOVE) continue;
    writes[m.id] = entryFor(m, [...tags, name]);
  }
  if (Object.keys(writes).length) await r.hset(KEY, writes);
  return Object.keys(writes).length;
}

/** Toglie l'etichetta dal movimento con questo id. */
export async function removeTag(id: string, tag: string): Promise<void> {
  const r = kv();
  if (!r) throw new Error("Storage non configurato");
  const e = await r.hget<TagEntry>(KEY, id);
  if (!e) return;
  const tags = e.tags.filter((t) => !sameTag(t, tag));
  if (tags.length) await r.hset(KEY, { [id]: { ...e, tags } });
  else await r.hdel(KEY, id);
}

/** Rinomina (`to`) o toglie da tutti i movimenti (`to` null) un'etichetta. Restituisce quanti movimenti cambiano. */
export async function renameTag(from: string, to: string | null): Promise<number> {
  const r = kv();
  if (!r) throw new Error("Storage non configurato");
  const store = await loadTagStore();
  const target = to === null ? null : cleanTag(to);
  if (to !== null && !target) throw new Error("Scrivi il nuovo nome");
  let changed = 0;
  for (const [id, e] of Object.entries(store)) {
    if (!e.tags.some((t) => sameTag(t, from))) continue;
    const rest = e.tags.filter((t) => !sameTag(t, from) && !(target && sameTag(t, target)));
    const tags = target ? [...rest, target] : rest;
    if (tags.length) await r.hset(KEY, { [id]: { ...e, tags } });
    else await r.hdel(KEY, id);
    changed++;
  }
  // La categoria legata all'etichetta la segue
  const cats = await listTagCategories();
  const old = tagKey(from);
  if (cats[old] && old !== (target && tagKey(target))) {
    if (target) await r.hset(CATEGORY_KEY, { [tagKey(target)]: cats[old] });
    await r.hdel(CATEGORY_KEY, old);
  }
  return changed;
}

const ONE_OFF_KEY = "saldi:tags:oneoff";

/** Etichette segnate come una tantum (oltre a "Una tantum", che lo è sempre). */
export async function listOneOffTags(): Promise<string[]> {
  const r = kv();
  if (!r) return [];
  return ((await r.smembers(ONE_OFF_KEY).catch(() => [])) ?? []).filter((x): x is string => typeof x === "string");
}

export async function setOneOffTag(tag: string, on: boolean): Promise<void> {
  const r = kv();
  if (!r) throw new Error("Storage non configurato");
  const name = cleanTag(tag);
  if (!name) return;
  const existing = (await listOneOffTags()).filter((t) => sameTag(t, name));
  if (existing.length) await r.srem(ONE_OFF_KEY, ...existing);
  if (on) await r.sadd(ONE_OFF_KEY, name);
}

/** Etichetta (minuscola) → categoria: i movimenti con quell'etichetta vanno lì, qualunque sia il negozio. */
const CATEGORY_KEY = "saldi:tags:category";
const tagKey = (t: string) => cleanTag(t).toLocaleLowerCase("it");

export async function listTagCategories(): Promise<Record<string, string>> {
  return (await kv()?.hgetall<Record<string, string>>(CATEGORY_KEY).catch(() => null)) ?? {};
}

export async function setTagCategory(tag: string, category: string | null): Promise<void> {
  const r = kv();
  if (!r) throw new Error("Storage non configurato");
  const name = tagKey(tag);
  if (!name) return;
  if (category) await r.hset(CATEGORY_KEY, { [name]: category });
  else await r.hdel(CATEGORY_KEY, name);
}
