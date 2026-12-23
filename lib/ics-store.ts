import "server-only";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { kv } from "./store";
import { loadOverview } from "./overview";
import { calendarFor, listDeadlines } from "./deadline-store";
import { loadForecast } from "./forecast-store";
import { toIcs, type CalendarEvent } from "./ics";
import { todayRome } from "./history";

/**
 * L'indirizzo del calendario: chi lo ha legge le scadenze, senza password. È casuale e si può cambiare o
 * spegnere quando vuoi. Gli importi ci sono solo se li chiedi, perché il calendario li copia da Google o Apple.
 */
export type CalendarFeed = { token: string; amounts: boolean; createdAt: string };

const KEY = "saldi:calendar-feed";
const HORIZON = 180;
/** Come il bot: solo i dati già salvati, mai una lettura dalle banche. */
const NO_PSU = { "Psu-Ip-Address": "127.0.0.1" };

export async function getFeed(): Promise<CalendarFeed | null> {
  return (await kv()?.get<CalendarFeed>(KEY).catch(() => null)) ?? null;
}

export async function saveFeed(f: CalendarFeed | null): Promise<void> {
  const r = kv();
  if (!r) throw new Error("Storage non configurato");
  if (f) await r.set(KEY, f);
  else await r.del(KEY);
}

export const newFeed = (amounts: boolean): CalendarFeed => ({ token: randomBytes(32).toString("base64url"), amounts, createdAt: new Date().toISOString() });

export function sameToken(a: string, b: string): boolean {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Scadenze e rate dei prossimi mesi, e gli stipendi attesi nei prossimi 30 giorni. Solo dati già salvati. */
export async function feedIcs(feed: CalendarFeed, now = new Date()): Promise<string> {
  const today = todayRome(now);
  const [o, manual] = await Promise.all([loadOverview(NO_PSU, { cacheOnly: true }), listDeadlines()]);
  const eur = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" }).format(n).replace(/\u00a0/g, " ");
  const withAmount = (name: string, amount: number | null) => (feed.amounts && amount !== null ? `${name}, ${eur(amount)}` : name);
  const notes = new Map(manual.map((d) => [d.id, d.note]));
  const events: CalendarEvent[] = calendarFor(o, manual, today, HORIZON).map((i) => ({
    uid: i.key,
    date: i.date,
    title: withAmount(i.name, i.amount),
    // Nelle note possono esserci importi (quelle degli scontrini): seguono la stessa scelta
    ...(feed.amounts && i.id && notes.get(i.id) ? { note: notes.get(i.id)! } : {}),
  }));
  const pay = o.moves.length ? (await loadForecast(o, today, { account: null, threshold: null }).catch(() => null))?.forecast.events.filter((e) => e.kind === "stipendio") : [];
  // Uno per mese: se la data attesa si sposta, si sposta l'evento e non ne compare un secondo
  for (const e of pay ?? []) events.push({ uid: `stipendio:${e.date.slice(0, 7)}`, date: e.date, title: withAmount("Stipendio atteso", e.amount) });
  return toIcs(events, now);
}
