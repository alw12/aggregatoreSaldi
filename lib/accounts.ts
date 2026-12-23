/**
 * I singoli conti: nome scelto da te, ordine, nascosti, soglia minima, andamento e i giroconti suggeriti
 * quando uno sta per restare scoperto. Logica pura (testata in accounts.test.ts); si salva in account-prefs.ts.
 */

import type { Snapshot } from "./history";
import { businessDay } from "./next-pay";

export type AccountPref = {
  /** Come lo chiami tu: solo per mostrarlo, il nome della banca resta quello dei movimenti. */
  nick?: string;
  /** Posto nell'elenco: più basso, più in alto. Senza, l'ordine è per saldo. */
  position?: number;
  /** Fuori dall'elenco della Panoramica; conta comunque nei totali. */
  hidden?: boolean;
  /** Avvisa se il saldo previsto scende sotto questa cifra (EUR). */
  threshold?: number;
};
export type AccountPrefs = Record<string, AccountPref>;

type Ref = { uid: string; iban?: string };

/** Le preferenze seguono l'IBAN: ricollegando la banca l'id del conto può cambiare, l'IBAN no. */
export const prefKey = (a: Ref) => a.iban?.replace(/\s/g, "").toUpperCase() || a.uid;
export const manualKey = (id: string) => `m:${id}`;

/** Dal nome nei movimenti ("Banca, conto") a quello scelto da te; solo i conti rinominati, e solo se il nome è di uno solo. */
export function movementLabels(sessions: { aspsp: { name: string }; accounts: (Ref & { label: string })[] }[], prefs: AccountPrefs): Record<string, string> {
  const all = sessions.flatMap((s) => s.accounts.map((a) => ({ name: `${s.aspsp.name}, ${a.label}`, nick: prefs[prefKey(a)]?.nick, bank: s.aspsp.name })));
  return Object.fromEntries(all.filter((a) => a.nick && all.filter((x) => x.name === a.name).length === 1).map((a) => [a.name, `${a.bank}, ${a.nick}`]));
}

/** Il nome corto, per le frasi: quello scelto da te, o la banca se lì hai un conto solo. */
export const shortName = (bank: string, a: { label: string; nick?: string }, siblings: number) => a.nick ?? (siblings === 1 ? bank : `${bank}, ${a.label}`);

/** L'indirizzo della scheda: i due punti di "m:<id>" non stanno bene in un percorso. */
export const accountHref = (id: string) => `/conto/${id.startsWith("m:") ? `m-${id.slice(2)}` : id}`;
export const accountIdOf = (slug: string) => (slug.startsWith("m-") ? `m:${slug.slice(2)}` : slug);

/** Toglie i campi vuoti: una preferenza senza niente dentro non si salva. */
export function cleanPref(p: AccountPref): AccountPref | null {
  const out: AccountPref = {};
  if (p.nick?.trim()) out.nick = p.nick.trim().slice(0, 60);
  if (p.position !== undefined) out.position = p.position;
  if (p.hidden) out.hidden = true;
  if (p.threshold !== undefined) out.threshold = p.threshold;
  return Object.keys(out).length ? out : null;
}

const byPosition = (a: number | undefined, b: number | undefined) => (a ?? Infinity) === (b ?? Infinity) ? 0 : (a ?? Infinity) - (b ?? Infinity);

type Bank = { sessionId: string; accounts: { uid: string; currency: string; amount: number | null; position?: number }[] };
const eurOf = (b: Bank) => b.accounts.reduce((s, a) => s + (a.currency === "EUR" ? (a.amount ?? 0) : 0), 0);
const firstOf = (b: Bank) => Math.min(...b.accounts.map((a) => a.position ?? Infinity));

/** Le banche nell'ordine scelto; senza una scelta quelle con più soldi in alto, quelle senza conti letti in fondo. */
export function orderBanks<T extends Bank>(banks: T[]): T[] {
  return banks
    .map((b) => ({ ...b, accounts: b.accounts.slice().sort((x, y) => byPosition(x.position, y.position)) }))
    .sort((a, b) => (a.accounts.length === 0 ? 1 : 0) - (b.accounts.length === 0 ? 1 : 0) || byPosition(firstOf(a), firstOf(b)) || eurOf(b) - eurOf(a));
}

export function orderManual<T extends { id: string }>(manual: T[], prefs: AccountPrefs): T[] {
  return manual.slice().sort((a, b) => byPosition(prefs[manualKey(a.id)]?.position, prefs[manualKey(b.id)]?.position));
}

/**
 * Sposta un conto di un posto. `groups`: i conti di ogni banca, nell'ordine in cui si vedono. Prima si muove
 * dentro la sua banca; arrivato al bordo si sposta tutta la banca, perché i suoi conti stanno insieme.
 */
export function moveAccount(groups: string[][], key: string, dir: -1 | 1): string[][] {
  const out = groups.map((g) => g.slice());
  const g = out.findIndex((x) => x.includes(key));
  if (g < 0) return out;
  const i = out[g].indexOf(key);
  if (out[g][i + dir] !== undefined) [out[g][i], out[g][i + dir]] = [out[g][i + dir], out[g][i]];
  else if (out[g + dir]) [out[g], out[g + dir]] = [out[g + dir], out[g]];
  return out;
}

export type SeriesPoint = { date: string; value: number };

/** Il saldo di un conto giorno per giorno. Se l'id è cambiato (banca ricollegata) lo ritrova dal nome. */
export function accountSeries(days: Pick<Snapshot, "date" | "accounts">[], id: string, name: string): SeriesPoint[] {
  return days.flatMap((d) => {
    const p = d.accounts?.find((a) => a.id === id) ?? d.accounts?.find((a) => a.name === name);
    return p ? [{ date: d.date, value: p.amount }] : [];
  });
}

const shiftDay = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** Quanto è cambiato il saldo in `n` giorni; null se lo storico non arriva così indietro. */
export function seriesChange(series: SeriesPoint[], amount: number | null, today: string, n: number): { delta: number; from: string } | null {
  if (amount === null) return null;
  const base = series.filter((p) => p.date <= shiftDay(today, -n)).at(-1);
  return base ? { delta: Math.round((amount - base.value) * 100) / 100, from: base.date } : null;
}

/** Dopo quanti giorni un saldo scritto a mano su un conto collegato è da ricontrollare. */
export const OVERRIDE_DAYS = 3;

export type Outlook = {
  id: string;
  name: string;
  /** Saldo di oggi. */
  amount: number;
  /** Il minimo previsto nei prossimi 30 giorni. */
  low: number;
  threshold: number | null;
  /** Il primo giorno sotto la soglia, se ci arriva. */
  below: string | null;
  /** Falso per i contanti e gli altri conti manuali: da lì non parte un bonifico. */
  canSend: boolean;
};
export type Transfer = { from: string; fromName: string; to: string; toName: string; amount: number; by: string; below: string; covers: boolean };

/**
 * Per ogni conto che scenderà sotto la soglia, da dove spostare i soldi. La cifra riporta alla soglia il minimo
 * previsto, arrotondata ai 10 € sopra; chi manda resta sopra la sua soglia (o sopra zero) per tutti i 30 giorni.
 * Si sceglie il conto con più margine. La data è il giorno lavorativo prima: un bonifico normale arriva l'indomani.
 */
export function suggestTransfers(accounts: Outlook[], today: string): Transfer[] {
  const spare = new Map(accounts.filter((a) => a.canSend && !a.below).map((a) => [a.id, Math.min(a.low, a.amount) - (a.threshold ?? 0)]));
  const short = accounts.filter((a) => a.below && a.threshold !== null).sort((a, b) => a.below!.localeCompare(b.below!));
  const out: Transfer[] = [];
  for (const a of short) {
    const need = Math.ceil((a.threshold! - a.low) / 10) * 10;
    const best = [...spare].sort((x, y) => y[1] - x[1])[0];
    if (!best || need <= 0) continue;
    const amount = Math.min(need, Math.floor(best[1] / 10) * 10);
    if (amount < 10) continue;
    spare.set(best[0], best[1] - amount);
    const by = businessDay(shiftDay(a.below!, -1), -1);
    out.push({
      from: best[0],
      fromName: accounts.find((x) => x.id === best[0])!.name,
      to: a.id,
      toName: a.name,
      amount,
      by: by < today ? today : by,
      below: a.below!,
      covers: amount >= need,
    });
  }
  return out;
}

const eur0 = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: "always" }).format(n).replace(/\u00a0/g, " ");
const dayLong = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

/** "Sposta 150 € da BBVA a Revolut entro martedì 5 gennaio." */
export function transferText(t: Transfer, today: string): string {
  return `Sposta ${eur0(t.amount)} da ${t.fromName} a ${t.toName} ${t.by <= today ? "oggi" : `entro ${dayLong(t.by)}`}${t.covers ? "" : ": non basta a coprire tutto, ma è il margine che c’è"}.`;
}
