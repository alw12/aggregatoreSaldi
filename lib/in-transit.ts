/**
 * Soldi in viaggio tra due tuoi conti: la ricarica della carta arriva subito, l'addebito sulla banca dopo qualche
 * giorno, e intanto gli stessi soldi si vedono in tutti e due i posti. E il contrario per il piano di accumulo:
 * usciti dal conto, non ancora diventati quote. Logica pura (testata in in-transit.test.ts).
 */

import { daysBetween } from "./bank-days";
import type { Movement } from "./flows";

export type TransitItem = { date: string; amount: number; to: string; from: string | null };
export type TransitAccount = { name: string; manualAt?: string | null };

const TOP_UP = /top.?up|\bricarica\b/i;
/** Entro quanti giorni la banca addebita la ricarica. Dopo, si considera arrivata da un conto che Saldi non vede. */
export const TOP_UP_DAYS = 7;

const isTopUp = (m: Movement) => m.kind === "internal" && m.amount > 0 && m.currency === "EUR" && !m.manual && TOP_UP.test(`${m.party} ${m.info?.text ?? ""}`);

/**
 * Le ricariche degli ultimi giorni senza ancora un addebito dello stesso importo su un altro tuo conto: vanno
 * tolte dalla liquidità. Il conto di partenza si impara dalle ricariche già abbinate (stessa carta nella
 * descrizione). Se il suo saldo l'hai scritto a mano da quel giorno in poi, la ricarica è già dentro.
 */
export function topUpsInTransit(moves: Movement[], accounts: TransitAccount[], today: string): TransitItem[] {
  const debits = moves.filter((m) => m.amount < 0 && m.currency === "EUR" && (m.kind === "internal" || m.toOwn) && !m.cash).sort((a, b) => a.date.localeCompare(b.date));
  const topUps = moves.filter((m) => m.date <= today && isTopUp(m)).sort((a, b) => a.date.localeCompare(b.date));
  const used = new Set<string>();
  const sources = new Map<string, string>();
  const waiting: Movement[] = [];
  for (const t of topUps) {
    const hit = debits.find((d) => {
      const gap = daysBetween(t.date, d.date);
      return !used.has(d.id) && d.account !== t.account && Math.abs(d.amount + t.amount) < 0.005 && gap >= -1 && gap <= TOP_UP_DAYS;
    });
    if (hit) {
      used.add(hit.id);
      sources.set(t.party, hit.account);
    } else if (daysBetween(t.date, today) <= TOP_UP_DAYS) waiting.push(t);
  }
  return waiting.flatMap((t): TransitItem[] => {
    const from = sources.get(t.party) ?? null;
    // Mai visto un addebito per ricariche come questa: non si sa se i soldi partono da un conto che Saldi legge
    if (!sources.size) return [];
    const written = accounts.find((a) => a.name === from)?.manualAt;
    if (written && written >= t.date) return [];
    return [{ date: t.date, amount: t.amount, to: t.account, from }];
  });
}

const BROKER_DEBIT = /domiciliazione|addebito diretto|\bsdd\b|scalable|trade ?republic|degiro|directa|moneyfarm/i;
/** Quanto aspettare al massimo le quote comprate con un addebito. */
export const INVEST_DAYS = 6;

/**
 * Addebiti di broker (piano di accumulo) più recenti dell'ultimo aggiornamento delle posizioni: soldi usciti
 * dal conto e non ancora nel portafoglio. Le quote si comprano il giorno dopo l'addebito, a volte due.
 */
export function investInTransit(moves: Movement[], syncedOn: string | null, today: string): TransitItem[] {
  if (!syncedOn) return [];
  return moves
    .filter((m) => m.kind === "invest" && !m.toOwn && m.amount < 0 && m.currency === "EUR" && BROKER_DEBIT.test(`${m.party} ${m.info?.text ?? ""}`))
    .filter((m) => m.date <= today && daysBetween(m.date, today) <= INVEST_DAYS && daysBetween(m.date, syncedOn) < 2)
    .map((m) => ({ date: m.date, amount: -m.amount, to: "Investimenti", from: m.account }));
}

/**
 * Un saldo scritto a mano serve finché la banca è indietro: quando una lettura fatta dopo dice la stessa cifra,
 * la banca ha raggiunto quel saldo e da lì in poi vale di nuovo lei.
 */
export function overrideCaughtUp(o: { amount: number; updatedAt: string; matchedAt?: string }, bank: { amount: number | null; stale: boolean; fetchedAt: string | null }): boolean {
  if (o.matchedAt) return true;
  return bank.amount !== null && !bank.stale && !!bank.fetchedAt && bank.fetchedAt > o.updatedAt && Math.abs(bank.amount - o.amount) < 0.005;
}
