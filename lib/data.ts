import "server-only";
import { after } from "next/server";
import { balancePair, EbError, getBalances, pickBalance, type PsuHeaders } from "./eb";
import {
  balanceRefreshRequestedAt,
  getCachedBalances,
  listSessions,
  lockBalanceRefresh,
  setCachedBalances,
  type CachedBalances,
  type StoredSession,
} from "./store";
import { listOverrides, matchOverride, type BalanceOverride } from "./manual";
import { overrideCaughtUp } from "./in-transit";
import { listAccountPrefs } from "./account-prefs";
import { prefKey, type AccountPref } from "./accounts";

export type AccountView = {
  uid: string;
  label: string;
  iban?: string;
  currency: string;
  amount: number | null;
  balanceType?: string;
  error?: string;
  manualAt?: string; // saldo inserito a mano che sostituisce quello della banca
  bankAmount?: number | null; // con un saldo a mano: quello che dice la banca (null se non risponde)
  pair?: { available: number; booked: number }; // disponibile e contabile, se la banca dà entrambi
  nick?: string; // il nome scelto da te: solo per mostrarlo, `label` resta la chiave dei movimenti
  position?: number;
  hidden?: boolean;
  threshold?: number;
  staleAt?: string; // la banca non ha risposto: è il saldo dell'ultima lettura riuscita
};

export type BankView = {
  sessionId: string;
  bank: string;
  country: string;
  validUntil: string;
  daysLeft: number;
  expired: boolean;
  fetchedAt: string | null;
  accounts: AccountView[];
  refreshing?: boolean; // lettura vecchia mostrata subito, la banca viene riletta in background
};

const CACHE_SECONDS = Number(process.env.BALANCE_CACHE_MINUTES ?? 5) * 60;
const FORCE_WINDOW_MS = 2 * 60_000;

function describeError(e: unknown): string {
  if (e instanceof EbError) {
    if (e.status === 401 || e.status === 403) return "Consenso scaduto o revocato: ricollega la banca";
    if (e.status === 429) return "Limite di letture raggiunto dalla banca, riprova più tardi";
    return `Errore ${e.status}`;
  }
  if (e instanceof Error && e.name === "TimeoutError") return "La banca non ha risposto in tempo";
  return e instanceof Error ? e.message : "Errore sconosciuto";
}

const isConsentError = (e: unknown) => e instanceof EbError && (e.status === 401 || e.status === 403);

/** Legge i saldi dalla banca; se un conto non risponde tiene il saldo dell'ultima lettura riuscita. */
async function readBank(s: StoredSession, psu: PsuHeaders, prev: CachedBalances | null) {
  const prevAccounts = (prev?.data.accounts ?? []) as AccountView[];
  let live = 0;
  const accounts = await Promise.all(
    s.accounts.map(async (a): Promise<AccountView> => {
      try {
        const balances = await getBalances(a.uid, psu);
        const b = pickBalance(balances);
        const pair = balancePair(balances);
        if (b) live++;
        return {
          uid: a.uid,
          label: a.label,
          iban: a.iban,
          currency: b?.balance_amount.currency ?? a.currency,
          amount: b ? Number(b.balance_amount.amount) : null,
          balanceType: b?.balance_type,
          ...(pair ? { pair } : {}),
          error: b ? undefined : "Nessun saldo restituito",
        };
      } catch (e) {
        const old = prevAccounts.find((x) => x.uid === a.uid && x.amount !== null);
        if (old && prev && !isConsentError(e)) return { ...old, label: a.label, staleAt: old.staleAt ?? prev.fetchedAt };
        return { uid: a.uid, label: a.label, iban: a.iban, currency: a.currency, amount: null, error: describeError(e) };
      }
    }),
  );

  const fetchedAt = new Date().toISOString();
  // Salva solo se almeno un conto è stato letto davvero dalla banca
  if (live > 0) await setCachedBalances(s.sessionId, { fetchedAt, data: { accounts } });
  return { fetchedAt: live > 0 ? fetchedAt : (prev?.fetchedAt ?? null), accounts };
}

export type LoadOptions = {
  /** true = aspetta sempre la banca se la lettura è vecchia (es. job giornaliero); altrimenti la rilegge in background. */
  live?: boolean;
  /** true = solo l'ultima lettura salvata, mai la banca (es. il connettore di Claude: le letture PSD2 sono contate). */
  cacheOnly?: boolean;
};

async function loadBank(s: StoredSession, psu: PsuHeaders, refreshAt: string | null, opts: LoadOptions): Promise<BankView> {
  const msLeft = new Date(s.validUntil).getTime() - Date.now();
  const base = {
    sessionId: s.sessionId,
    bank: s.aspsp.name,
    country: s.aspsp.country,
    validUntil: s.validUntil,
    daysLeft: Math.max(0, Math.floor(msLeft / 86_400_000)),
    expired: msLeft <= 0,
  };

  if (base.expired) {
    return {
      ...base,
      fetchedAt: null,
      accounts: s.accounts.map((a) => ({ ...a, amount: null, error: "Consenso scaduto: ricollega la banca" })),
    };
  }

  const cached = await getCachedBalances(s.sessionId);
  if (opts.cacheOnly) {
    return cached
      ? { ...base, fetchedAt: cached.fetchedAt, accounts: cached.data.accounts as AccountView[] }
      : { ...base, fetchedAt: null, accounts: s.accounts.map((a) => ({ ...a, amount: null, error: "Mai letto: apri Saldi per leggerlo" })) };
  }
  // "Aggiorna" appena premuto: aspetta la banca. Se la banca non risponde, dopo un paio di minuti
  // si torna a mostrare subito l'ultima lettura, invece di riaspettarla a ogni apertura
  const forced =
    !!cached && !!refreshAt && refreshAt > cached.fetchedAt && Date.now() - new Date(refreshAt).getTime() < FORCE_WINDOW_MS;
  if (cached && !forced) {
    const old = Date.now() - new Date(cached.fetchedAt).getTime() > CACHE_SECONDS * 1000;
    if (!old) return { ...base, fetchedAt: cached.fetchedAt, accounts: cached.data.accounts as AccountView[] };
    if (!opts.live) {
      // Mostra subito l'ultima lettura: la prossima apertura avrà quella nuova
      after(async () => {
        if (await lockBalanceRefresh(s.sessionId)) await readBank(s, psu, cached).catch(() => undefined);
      });
      return { ...base, fetchedAt: cached.fetchedAt, accounts: cached.data.accounts as AccountView[], refreshing: true };
    }
  }

  return { ...base, ...(await readBank(s, psu, cached)) };
}

/** Il saldo a mano sostituisce quello della banca finché la banca non lo raggiunge; da lì vale di nuovo la banca. */
function applyOverride(a: AccountView, o: BalanceOverride | undefined, fetchedAt: string | null): AccountView {
  if (o && overrideCaughtUp(o, { amount: a.amount, stale: !!a.staleAt, fetchedAt })) {
    if (a.amount === null) return a;
    if (!o.matchedAt) void matchOverride(a.uid, o).catch(() => undefined);
    return a;
  }
  return o ? { ...a, amount: o.amount, error: undefined, manualAt: o.updatedAt, bankAmount: a.amount } : a;
}

const withPref = (a: AccountView, p: AccountPref | undefined): AccountView => (p ? { ...a, ...p } : a);

export async function loadDashboard(psu: PsuHeaders, opts: LoadOptions = {}): Promise<BankView[]> {
  const [sessions, overrides, refreshAt, prefs] = await Promise.all([listSessions(), listOverrides(), balanceRefreshRequestedAt(), listAccountPrefs().catch(() => ({}) as Record<string, AccountPref>)]);
  const banks = await Promise.all(sessions.map((s) => loadBank(s, psu, refreshAt, opts)));
  // Gli override si applicano dopo la cache, così modificarli ha effetto subito
  return banks.map((b) => ({ ...b, accounts: b.accounts.map((a) => withPref(applyOverride(a, overrides[a.uid], b.fetchedAt), prefs[prefKey(a)])) }));
}

/** Header PSU: segnalano alla banca che l'utente è presente, evitando il limite di 4 letture/giorno. */
export function psuHeadersFrom(h: Headers): PsuHeaders {
  const ip = (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || h.get("x-real-ip") || "127.0.0.1";
  const headers: PsuHeaders = {
    "Psu-Ip-Address": ip,
    "Psu-User-Agent": h.get("user-agent") ?? "Mozilla/5.0",
    "Psu-Accept": h.get("accept") ?? "text/html",
    "Psu-Accept-Language": h.get("accept-language") ?? "it-IT",
    "Psu-Accept-Encoding": h.get("accept-encoding") ?? "gzip",
    "Psu-Accept-Charset": "utf-8",
    "Psu-Referer": h.get("referer") ?? "",
  };
  return Object.fromEntries(Object.entries(headers).filter(([, v]) => v));
}
