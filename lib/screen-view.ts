import { daysUntil } from "./deadlines";

/**
 * Piccoli calcoli di presentazione per le schermate Portafoglio, Buoni, Carte, Stipendio, Salute e Scadenze:
 * puri, così si provano senza pagina.
 */

/** La sigla nel tondo di una posizione: il simbolo senza borsa o valuta, o le iniziali del nome. */
export function tickerOf(h: { id: string; symbol: string | null; name: string }): string {
  if (h.symbol) return h.symbol.split(/[.-]/)[0].slice(0, 4).toUpperCase();
  // Un simbolo inserito a mano (BTC, ETH-EUR) è già la sigla; un ISIN no
  if (!/^[A-Z]{2}[A-Z0-9]{9}\d$/i.test(h.id)) return h.id.split(/[.-]/)[0].slice(0, 4).toUpperCase();
  const initials = h.name
    .split(/\s+/)
    .map((w) => w.replace(/[^\p{L}\p{N}]/gu, "")[0] ?? "")
    .join("");
  return (initials || h.id.slice(0, 2)).slice(0, 4).toUpperCase();
}

export type StackSegment = { key: string; label: string; value: number; share: number };

/** I pezzi di una barra divisa: senza voci vuote o negative, dalla più grande, con la quota del totale. */
export function stackSegments(rows: { key: string; label: string; value: number }[]): StackSegment[] {
  const kept = rows.filter((r) => r.value > 0).sort((a, b) => b.value - a.value);
  const total = kept.reduce((s, r) => s + r.value, 0);
  return kept.map((r) => ({ ...r, share: r.value / total }));
}

/** Anni interi fra due date YYYY-MM-DD, contando gli anniversari. */
function fullYears(from: string, to: string): number {
  const years = Number(to.slice(0, 4)) - Number(from.slice(0, 4));
  return to.slice(5) >= from.slice(5) ? years : years - 1;
}

/** Dove è il buono sulla strada verso la scadenza: "anno 5 di 12". Senza durata, null. */
export function bondProgress(subscribedAt: string, maturityYears: number | null, today: string): { year: number; of: number; ratio: number } | null {
  if (!maturityYears || maturityYears <= 0) return null;
  const done = Math.max(0, fullYears(subscribedAt, today));
  return { year: Math.min(done + 1, maturityYears), of: maturityYears, ratio: Math.min(1, done / maturityYears) };
}

/** Quanto manca a una data: "oggi", "domani", "tra 9 giorni", "scaduta da 3 giorni". */
export function dueLabel(today: string, date: string): string {
  const n = daysUntil(today, date);
  if (n < 0) return `scaduta da ${-n} ${n === -1 ? "giorno" : "giorni"}`;
  return n === 0 ? "oggi" : n === 1 ? "domani" : `tra ${n} giorni`;
}

/** Quanto è pieno un anello: fra 0 e 1, 0 se il massimo o il valore non hanno senso. */
export function ringRatio(value: number, max: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(max) || max <= 0) return 0;
  return Math.min(1, Math.max(0, value / max));
}
