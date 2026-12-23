/**
 * Prelievi al bancomat: i soldi non sono spesi, sono passati dal conto al portafoglio. Con un conto Contanti
 * scelto, da quel giorno i prelievi diventano giroconti e l'importo si aggiunge ai contanti, una volta sola.
 * Logica pura (testata in withdrawals.test.ts); il salvataggio è in withdrawal-store.ts.
 */
import type { Movement } from "./flows";
import { channelOf, moveDetails } from "./move-details";

/** `since`: il giorno in cui l'hai acceso. I prelievi di prima restano spese e non toccano il saldo. */
export type AtmSettings = { account: string; since: string };

// "ATM Milano" è l'azienda dei trasporti, non uno sportello
const TRANSIT = /\batm\s+(s\.?p\.?a|milano|mi\b|biglietti|metro)|\batm\.it\b|atac|azienda trasporti/i;
const FEE = /^\s*(commission|spese|costo|canone|recupero)/i;

export function isWithdrawal(m: Movement): boolean {
  if (m.amount >= 0 || m.manual || FEE.test(m.party)) return false;
  const text = `${m.info?.text ?? ""} ${m.party} ${m.info?.code ?? ""}`;
  if (TRANSIT.test(text) || (m.info?.mcc && m.info.mcc !== "6011")) return false;
  return channelOf(text, m.info?.mcc).channel === "atm";
}

/** I prelievi da `since` diventano giroconti, segnati `cash`. */
export function markWithdrawals(moves: Movement[], cfg: AtmSettings | null): Movement[] {
  if (!cfg) return moves;
  return moves.map((m) => (m.date >= cfg.since && !m.imported && m.currency === "EUR" && isWithdrawal(m) ? { ...m, kind: "internal" as const, toOwn: undefined, cash: true as const } : m));
}

export type DueWithdrawal = { key: string; day: string; amount: number };

/**
 * I prelievi contabilizzati da aggiungere ai contanti. La chiave è fatta di conto, giorno, importo e numero
 * d'ordine, non dell'id: alcune banche lo cambiano da una lettura all'altra e il prelievo conterebbe due volte.
 */
export function dueWithdrawals(moves: Movement[], cfg: AtmSettings, done: Record<string, unknown>): DueWithdrawal[] {
  const seen = new Map<string, number>();
  const out: DueWithdrawal[] = [];
  for (const m of moves) {
    if (!m.cash || m.info?.pending) continue;
    const base = `${m.account}|${m.date}|${Math.round(-m.amount * 100)}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    const key = `${base}|${n}`;
    const day = moveDetails(m).date;
    if (day >= cfg.since && !(key in done)) out.push({ key, day, amount: -m.amount });
  }
  return out;
}

/** Quanto aggiungere: i prelievi fino al giorno in cui hai contato i contanti ci sono già dentro. */
export function cashToAdd(due: DueWithdrawal[], countedOn: string | null): number {
  return Math.round(due.filter((d) => !countedOn || d.day > countedOn).reduce((t, d) => t + d.amount, 0) * 100) / 100;
}

/** Il conto manuale che sembra quello dei contanti, da proporre. */
export const looksLikeCash = (name: string) => /contant|\bcash\b|portafogli/i.test(name);
