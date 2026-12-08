import "server-only";
import { redis } from "./store";

/** Fotografia giornaliera del patrimonio, per il grafico dell'andamento. */
export type Snapshot = {
  date: string; // YYYY-MM-DD, ora di Roma
  total: number; // netto: liquidità + investimenti − carte − debiti
  cash: number;
  invested: number;
  cards: number;
  debts?: number; // assente nelle fotografie salvate prima dei debiti
  /** Saldo di ogni conto in EUR (banche e conti manuali); assente nelle fotografie più vecchie. */
  accounts?: AccountPoint[];
  /** Guadagno sugli investimenti con prezzo di carico, buoni compresi; assente nelle fotografie più vecchie. */
  invGain?: number;
};

export type AccountPoint = { id: string; name: string; amount: number };

/** Un punto della giornata: cosa c'era sui conti e il patrimonio netto a quell'ora. */
export type IntradayPoint = { at: string; cash: number; total: number; invested: number };

const KEY = "saldi:history";
const INTRADAY_KEY = "saldi:intraday";
/** Un punto ogni 5 minuti al massimo, tenuti per 35 giorni (circa 10.000 punti). */
const INTRADAY_EVERY_S = 5 * 60;
const INTRADAY_KEEP_MS = 35 * 86_400_000;

export function todayRome(now = new Date()): string {
  // en-CA formatta come YYYY-MM-DD
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome" }).format(now);
}

/** Salva (o sovrascrive) la fotografia di oggi. Errori ignorati: il grafico non deve rompere la dashboard. */
export async function recordSnapshot(s: Omit<Snapshot, "date">): Promise<void> {
  const r = redis();
  if (!r) return;
  const round = (n: number) => Math.round(n * 100) / 100;
  const snap: Snapshot = {
    date: todayRome(),
    total: round(s.total),
    cash: round(s.cash),
    invested: round(s.invested),
    cards: round(s.cards),
    debts: round(s.debts ?? 0),
    ...(s.accounts ? { accounts: s.accounts.map((a) => ({ ...a, amount: round(a.amount) })) } : {}),
    ...(s.invGain !== undefined ? { invGain: round(s.invGain) } : {}),
  };
  try {
    await r.hset(KEY, { [snap.date]: snap });
    await recordIntraday(r, snap);
  } catch {
    // storico non essenziale
  }
}

/** Aggiunge un punto alla serie della giornata, se l'ultimo ha più di 5 minuti; toglie quelli troppo vecchi. */
async function recordIntraday(r: NonNullable<ReturnType<typeof redis>>, s: Snapshot): Promise<void> {
  if ((await r.set(`${INTRADAY_KEY}:lock`, 1, { nx: true, ex: INTRADAY_EVERY_S - 10 })) !== "OK") return;
  const now = Date.now();
  const point: IntradayPoint = { at: new Date(now).toISOString(), cash: s.cash, total: s.total, invested: s.invested };
  await r.zadd(INTRADAY_KEY, { score: now, member: JSON.stringify(point) });
  await r.zremrangebyscore(INTRADAY_KEY, 0, now - INTRADAY_KEEP_MS);
}

/** Punti della giornata dalle ultime `hours` ore, dal più vecchio. */
export async function loadIntraday(hours = 24): Promise<IntradayPoint[]> {
  const r = redis();
  if (!r) return [];
  const raw = await r.zrange<(string | IntradayPoint)[]>(INTRADAY_KEY, Date.now() - hours * 3_600_000, "+inf", { byScore: true });
  // Il client Upstash può restituire il JSON già decodificato
  return raw.map((m) => (typeof m === "string" ? (JSON.parse(m) as IntradayPoint) : m));
}

/** Ultimi `days` giorni registrati, dal più vecchio. */
export async function loadHistory(days = 365): Promise<Snapshot[]> {
  const r = redis();
  if (!r) return [];
  const data = (await r.hgetall<Record<string, Snapshot>>(KEY)) ?? {};
  return Object.values(data)
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-days);
}
