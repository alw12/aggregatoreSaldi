import type { Movement } from "./flows";

/**
 * Archivio dei movimenti: le banche PSD2 danno solo gli ultimi 90-120 giorni, Saldi tiene tutto quello
 * che ha letto. Logica pura (testata in move-archive.test.ts); la lettura e scrittura su Redis è in
 * transactions.ts.
 */

/** Quanto indietro si caricano i movimenti per le pagine: 13 mesi, per confrontare con l'anno prima. */
export const LOAD_DAYS = 400;

/**
 * Unisce una lettura dalla banca con l'archivio. Da `from` in poi vale la banca (che ha la versione
 * aggiornata, e dove un movimento in attesa sparito è davvero sparito); prima di `from` vale l'archivio,
 * senza i movimenti rimasti in attesa, che la banca non ha mai contabilizzato.
 */
export function mergeArchive(fresh: Movement[], archived: Movement[], from: string): Movement[] {
  const earliest = fresh.reduce((min, m) => (m.date < min ? m.date : min), from);
  const ids = new Set(fresh.map((m) => m.id));
  const older = archived.filter((m) => m.date < earliest && !m.info?.pending && !ids.has(m.id));
  return [...fresh, ...older].sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
}

/** Anni (YYYY) dal giorno `from` a `to` compresi: l'archivio è diviso per anno, per tenere piccole le chiavi. */
export function yearsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let y = Number(from.slice(0, 4)); y <= Number(to.slice(0, 4)); y++) out.push(String(y));
  return out;
}

/** Movimenti divisi per anno della data. */
export function byYear(moves: Movement[]): Map<string, Movement[]> {
  const map = new Map<string, Movement[]>();
  for (const m of moves) {
    const y = m.date.slice(0, 4);
    const list = map.get(y);
    if (list) list.push(m);
    else map.set(y, [m]);
  }
  return map;
}
