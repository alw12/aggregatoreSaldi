/**
 * Etichette sui movimenti ("Lisbona 2026", "Lavori casa"): per vedere il totale di un viaggio o di un
 * progetto anche quando le spese sono sparse in mesi e categorie diverse. Logica pura (testata in tags.test.ts);
 * la lettura e scrittura su Redis è in tag-store.ts.
 */

import type { Movement } from "./flows";
import { CATEGORIES, categorize, type CatOpts, type CategoryKey } from "./categories";
import { fingerprint } from "./spend-notify";

/** Etichette salvate per un movimento, con l'impronta per ritrovarlo se la banca gli cambia id. */
export type TagEntry = { tags: string[]; fp: string; date: string };
export type TagStore = Record<string, TagEntry>;

export const MAX_TAG = 40;
export const MAX_TAGS_PER_MOVE = 5;

/** Nome pulito: spazi compattati, al massimo MAX_TAG caratteri; "" se vuoto. */
export const cleanTag = (s: string) => s.replace(/\s+/g, " ").trim().slice(0, MAX_TAG).trim();

/** Stessa etichetta a meno di maiuscole e spazi. */
export const sameTag = (a: string, b: string) => cleanTag(a).toLocaleLowerCase("it") === cleanTag(b).toLocaleLowerCase("it");

/** Scrive l'etichetta come quella già usata, se c'è ("lisbona" → "Lisbona 2026" no, "lisbona 2026" → "Lisbona 2026" sì). */
export function canonicalTag(tag: string, known: string[]): string {
  const t = cleanTag(tag);
  return known.find((k) => sameTag(k, t)) ?? t;
}

export const entryFor = (m: Movement, tags: string[]): TagEntry => ({ tags, fp: fingerprint(m), date: m.date });

const dayDiff = (a: string, b: string) => Math.abs(Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000;

/**
 * Etichette di ogni movimento (id → etichette). Un movimento salvato con un id che non c'è più (era in attesa
 * e la banca l'ha contabilizzato con un id nuovo) si ritrova dall'impronta, entro 10 giorni.
 */
export function resolveTags(moves: Movement[], store: TagStore): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const ids = new Set(moves.map((m) => m.id));
  const lost: TagEntry[] = [];
  for (const [id, e] of Object.entries(store)) {
    if (!e?.tags?.length) continue;
    if (ids.has(id)) out.set(id, e.tags);
    else lost.push(e);
  }
  for (const e of lost) {
    const m = moves.find((x) => !out.has(x.id) && !store[x.id] && fingerprint(x) === e.fp && dayDiff(x.date, e.date) <= 10);
    if (m) out.set(m.id, e.tags);
  }
  return out;
}

export type TagSummary = {
  name: string;
  count: number;
  spent: number; // uscite (EUR), senza giroconti né soldi messi da parte
  received: number; // entrate (EUR): rimborsi, quote degli amici
  net: number; // speso − ricevuto
  from: string;
  to: string;
  categories: { key: CategoryKey; label: string; color: number; total: number }[];
  moves: Movement[]; // dal più recente
};

/** Le etichette con i loro movimenti e totali, dalla più recente. */
export function tagSummaries(moves: Movement[], tagged: Map<string, string[]>, cat: CatOpts = {}): TagSummary[] {
  const map = new Map<string, TagSummary>();
  for (const m of moves) {
    for (const name of tagged.get(m.id) ?? []) {
      const key = name.toLocaleLowerCase("it");
      const t = map.get(key) ?? { name, count: 0, spent: 0, received: 0, net: 0, from: m.date, to: m.date, categories: [], moves: [] };
      t.count++;
      t.moves.push(m);
      if (m.date < t.from) t.from = m.date;
      if (m.date > t.to) t.to = m.date;
      // Giroconti e soldi messi da parte non sono né spese né rimborsi
      if (m.currency === "EUR" && m.kind === "out") t.spent -= m.amount;
      if (m.currency === "EUR" && m.kind === "in") t.received += m.amount;
      map.set(key, t);
    }
  }
  return [...map.values()]
    .map((t) => {
      const byCat = new Map<CategoryKey, number>();
      for (const m of t.moves) if (m.kind === "out" && m.currency === "EUR") byCat.set(categorize(m, cat), (byCat.get(categorize(m, cat)) ?? 0) - m.amount);
      const categories = [...byCat.entries()].map(([key, total]) => ({ key, ...CATEGORIES[key], total })).sort((a, b) => b.total - a.total);
      return { ...t, net: t.spent - t.received, categories, moves: t.moves.sort((a, b) => b.date.localeCompare(a.date)) };
    })
    .sort((a, b) => b.to.localeCompare(a.to) || a.name.localeCompare(b.name));
}
