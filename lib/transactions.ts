import "server-only";
import { cache } from "react";
import { EbError, getTransactions, type PsuHeaders, type Transaction } from "./eb";
import { listSessions, kv } from "./store";
import { learnHome } from "./categories";
import { classifyMove, ownPattern, pairArrivals, type MoveInfo, type Movement } from "./flows";
import { applyLoanPayments } from "./debts";
import { recordDeductions } from "./deductions-store";
import { byYear, LOAD_DAYS, mergeArchive, yearsBetween } from "./move-archive";
import { notifyNewSpending } from "./spend-alerts";
import { notifySalary } from "./salary-alerts";
import { notifyRepayments } from "./credit-store";
import { tagTripSpends } from "./trip-store";
import { asMovement, listManualMoves } from "./manual-moves";
import { markWithdrawals } from "./withdrawals";
import { importedMoves, listImports } from "./import-store";
import { applyWithdrawals, getAtm } from "./withdrawal-store";

/**
 * Movimenti di tutti i conti collegati. La banca dà gli ultimi ~4 mesi, riletti al massimo ogni 6 ore
 * (le banche limitano le letture); tutto quello che è stato letto resta nell'archivio, diviso per anno,
 * così le pagine vedono gli ultimi 13 mesi anche quando la banca non li dà più.
 */

const TTL = 6 * 3600;
// Alcune banche (es. BancoPosta, BBVA) rifiutano con 422 (o 400) un periodo più lungo di quanto concedono senza
// nuova SCA: si riprova con finestre più corte
const WINDOWS = [120, 89, 30];
// La prima lettura di ogni conto chiede prima 12 e 6 mesi: molte banche li danno, soprattutto subito dopo la SCA
// del collegamento. Quello che arriva resta nell'archivio, poi bastano le finestre normali
const DEEP_WINDOWS = [365, 180, ...WINDOWS];
const DEEP_PAGES = 40;
const deepKey = (uid: string) => `saldi:txa:deep:${uid}`;
/** Esito della lettura lunga di un conto: quanti giorni ha concesso la banca. */
type DeepRead = { at: string; days: number };

const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

const archiveKey = (uid: string, year: string) => `saldi:txa:${uid}:${year}`;

async function fetchWithShorterWindows(uid: string, psu: PsuHeaders, deep: boolean): Promise<{ txs: Transaction[]; from: string; days: number }> {
  let last: unknown;
  for (const days of deep ? DEEP_WINDOWS : WINDOWS) {
    try {
      const from = daysAgo(days);
      return { txs: await getTransactions(uid, from, psu, deep ? DEEP_PAGES : undefined), from, days };
    } catch (e) {
      last = e;
      if (!(e instanceof EbError && (e.status === 422 || e.status === 400))) throw e;
    }
  }
  throw last;
}

export type MovementsResult = { moves: Movement[]; errors: string[]; fetchedAt: string | null };

function partyOf(t: Transaction): string {
  const counter = t.credit_debit_indicator === "DBIT" ? t.creditor?.name : t.debtor?.name;
  const text = counter || t.remittance_information?.filter(Boolean).join(" ") || t.bank_transaction_code?.description || "Movimento";
  return text.replace(/\s+/g, " ").trim().slice(0, 80);
}

const clip = (s: string | undefined | null, n: number) => s?.replace(/\s+/g, " ").trim().slice(0, n) || undefined;

/** Dettagli per la scheda del movimento: solo i campi che la banca riempie, accorciati (stanno in cache). */
function infoOf(t: Transaction): MoveInfo {
  const party = t.credit_debit_indicator === "DBIT" ? t.creditor : t.debtor;
  const addr = party?.postal_address;
  const code = t.bank_transaction_code;
  const orig = t.exchange_rate?.instructed_amount;
  const origAmount = orig ? Number(orig.amount) : NaN;
  const rate = Number(t.exchange_rate?.exchange_rate);
  const street = [addr?.street_name, addr?.building_number].filter(Boolean).join(" ");
  const info: MoveInfo = {
    text: clip(t.remittance_information?.filter(Boolean).join(" "), 300),
    code: clip([code?.description, code?.code && [code.code, code.sub_code].filter(Boolean).join("/")].filter(Boolean).join(" · "), 80),
    mcc: /^\d{4}$/.test(t.merchant_category_code ?? "") ? t.merchant_category_code : undefined,
    opDate: t.transaction_date ?? undefined,
    booked: t.booking_date ?? undefined,
    valueDate: t.value_date ?? undefined,
    pending: t.status === "PDNG" || undefined,
    town: clip(addr?.town_name, 60),
    country: /^[A-Z]{2}$/.test(addr?.country ?? "") ? addr?.country : undefined,
    address: clip(street ? [street, addr?.post_code].filter(Boolean).join(", ") : addr?.address_line?.join(", "), 120),
    original:
      orig && orig.currency !== t.transaction_amount.currency && Number.isFinite(origAmount)
        ? { amount: origAmount, currency: orig.currency, ...(Number.isFinite(rate) && rate > 0 ? { rate } : {}) }
        : undefined,
    note: clip(t.note, 140),
  };
  for (const k of Object.keys(info) as (keyof MoveInfo)[]) if (info[k] === undefined) delete info[k];
  return info;
}

function describe(e: unknown): string {
  if (e instanceof EbError && e.status === 422) {
    // Il corpo spiega il motivo (es. periodo non consentito): lo mostriamo abbreviato
    const detail = e.body.match(/"(?:message|detail|error)"\s*:\s*"([^"]{1,140})/)?.[1];
    return `la banca non concede i movimenti${detail ? ` (${detail})` : ""}`;
  }
  if (e instanceof EbError) return e.status === 429 ? "limite di letture raggiunto, riprova più tardi" : e.status === 401 || e.status === 403 ? "consenso scaduto o senza accesso ai movimenti" : `errore ${e.status}`;
  return e instanceof Error ? e.message : String(e);
}

type Cached = { fetchedAt: string; moves: Movement[]; from?: string };

/** `psu` vuoto = nessuna lettura dalla banca, solo cache (per non consumare il limite giornaliero). */
export async function loadMovements(psu: PsuHeaders | null): Promise<MovementsResult> {
  // Più parti della stessa pagina chiedono i movimenti: si caricano una volta sola per richiesta
  const res = await loadMovementsOnce(JSON.stringify(psu));
  return { ...res, moves: [...res.moves], errors: [...res.errors] };
}

const loadMovementsOnce = cache((psu: string) => readMovements(JSON.parse(psu) as PsuHeaders | null));

async function readMovements(psu: PsuHeaders | null): Promise<MovementsResult> {
  const r = kv();
  const sessions = (await listSessions()).filter((s) => new Date(s.validUntil).getTime() > Date.now());
  const ownIbans = new Set(sessions.flatMap((s) => s.accounts.map((a) => a.iban?.replace(/\s/g, "").toUpperCase())).filter((x): x is string => !!x));
  const bankNames = sessions.map((s) => s.aspsp.name);
  const labels = sessions.flatMap((s) => s.accounts.map((a) => a.label));
  const errors: string[] = [];
  const stamps: string[] = [];
  let fresh = false;
  const loadFrom = daysAgo(LOAD_DAYS);
  const years = yearsBetween(loadFrom, daysAgo(0));
  const accounts = sessions.flatMap((s) => s.accounts.map((a) => ({ s, a })));
  // L'archivio di tutti i conti con una sola richiesta: un anno per chiave
  const archiveKeys = accounts.flatMap(({ a }) => years.map((y) => archiveKey(a.uid, y)));
  // …e nello stesso giro le letture salvate di ogni conto
  const txKeys = accounts.map(({ a }) => `saldi:tx:${a.uid}`);
  const [archives, cachedAll, manualMoves, atm, imports] = await Promise.all([
    r && archiveKeys.length ? r.mget<(Movement[] | null)[]>(...archiveKeys).catch(() => [] as (Movement[] | null)[]) : [],
    r && txKeys.length ? r.mget<(Cached | null)[]>(...txKeys).catch(() => [] as (Cached | null)[]) : [],
    // Movimenti scritti a mano (contanti, conti non collegati): restano come li hai scritti, senza riclassificarli
    listManualMoves().catch(() => []),
    getAtm(),
    listImports().catch(() => []),
  ]);

  const lists = await Promise.all(
    accounts.map(async ({ s, a }, i): Promise<Movement[]> => {
        const key = txKeys[i];
        const cached = cachedAll[i] ?? null;
        const archived = years.flatMap((_, j) => archives[i * years.length + j] ?? []);
        const own = ownPattern(s.aspsp.name, bankNames, labels);
        // La classificazione si rifà a ogni lettura: cambia se colleghi o scolleghi una banca
        const reclassify = (moves: Movement[]) =>
          moves.filter((m) => m.date >= loadFrom).map((m) => ({ ...m, toOwn: undefined, arrived: undefined, ...classifyMove(m.amount, m.party, m.counterIban ?? null, ownIbans, own, m.info?.text, s.aspsp.name) }));
        if (cached) {
          stamps.push(cached.fetchedAt);
          return reclassify(mergeArchive(cached.moves, archived, cached.from ?? daysAgo(0)));
        }
        // Senza lettura dalla banca restano comunque i movimenti archiviati
        if (!psu) return reclassify(archived);
        try {
          // Lettura lunga solo la prima volta per conto (o dopo un ricollegamento, che dà conti nuovi)
          const deep = r ? !(await r.get<DeepRead>(deepKey(a.uid))) : false;
          const { txs, from, days } = await fetchWithShorterWindows(a.uid, psu, deep);
          const account = `${s.aspsp.name}, ${a.label}`;
          const moves = txs
            .filter((t) => t.status !== "RJCT")
            .map((t, i): Movement => {
              const amount = Number(t.transaction_amount.amount) * (t.credit_debit_indicator === "DBIT" ? -1 : 1);
              const counterIban = (t.credit_debit_indicator === "DBIT" ? t.creditor_account?.iban : t.debtor_account?.iban) ?? null;
              const party = partyOf(t);
              const info = infoOf(t);
              return {
                id: `${a.uid}:${t.entry_reference ?? t.transaction_id ?? i}`,
                date: t.booking_date ?? t.value_date ?? t.transaction_date ?? daysAgo(0),
                amount,
                currency: t.transaction_amount.currency,
                party,
                account,
                counterIban,
                ...classifyMove(amount, party, counterIban, ownIbans, own, info.text, s.aspsp.name),
                info,
              };
            });
          const value: Cached = { fetchedAt: new Date().toISOString(), moves, from };
          const all = mergeArchive(moves, archived, from);
          if (r) {
            await r.set(key, value, { ex: TTL });
            if (deep) await r.set(deepKey(a.uid), { at: value.fetchedAt, days } satisfies DeepRead).catch(() => undefined);
            // Si riscrivono per intero solo gli anni letti sopra; quelli più vecchi restano come sono
            const parts = byYear(all);
            const writes = years.filter((y) => parts.has(y)).map((y) => [archiveKey(a.uid, y), parts.get(y)!] as const);
            await Promise.all(writes.map(([k, v]) => r.set(k, v))).catch(() => undefined);
          }
          stamps.push(value.fetchedAt);
          fresh = true;
          return reclassify(all);
        } catch (e) {
          errors.push(`${s.aspsp.name} ${a.label}: ${describe(e)}`);
          return reclassify(archived);
        }
    }),
  );
  // Il bonifico a un tuo conto conta nel giorno in cui arriva sull'altro conto
  const manual = manualMoves.filter((m) => m.date >= loadFrom).map(asMovement);
  // I file della banca caricati a mano, senza quello che la banca ha già dato
  const imported = classifyImported(await importedMoves([...lists.flat(), ...manual], loadFrom, daysAgo(0), imports).catch(() => []), sessions, ownIbans);
  const moves = learnHome(markWithdrawals(pairArrivals([...lists.flat(), ...manual, ...imported]), atm).sort((a, b) => b.date.localeCompare(a.date)));
  // Gli importati sono storia vecchia: non scalano debiti, non fanno partire avvisi e non chiudono crediti
  const live = imported.length ? moves.filter((m) => !m.imported) : moves;
  // Le rate dei prestiti con "scala in automatico" vengono tolte dal debito appena compaiono
  // Le spese detraibili si salvano per anno: la banca dà solo gli ultimi mesi, il 730 vuole l'anno intero
  // Modalità viaggio: l'etichetta alle spese nuove, prima del messaggio su Telegram che la mostra
  // I prelievi al bancomat si aggiungono ai contanti, se hai scelto il conto
  // (lavori indipendenti: vanno insieme)
  await Promise.all([
    applyLoanPayments(live).catch(() => 0),
    recordDeductions(live).catch(() => 0),
    applyWithdrawals(live, atm).catch(() => 0),
    fresh ? tagTripSpends(live).catch(() => 0) : 0,
  ]);
  // Spese nuove su Telegram: solo quando qualche conto è stato appena riletto dalla banca
  if (fresh) await notifyNewSpending(live).catch(() => 0);
  // Lo stipendio appena arrivato: quanto mettere da parte subito
  if (fresh) await notifySalary(live).catch(() => 0);
  // Soldi anticipati per qualcuno e appena restituiti
  if (fresh) await notifyRepayments(live).catch(() => 0);
  return { moves, errors, fetchedAt: stamps.sort()[0] ?? null };
}

/** Giroconti e soldi messi da parte tra i movimenti importati, con le stesse regole di quelli della banca. */
function classifyImported(moves: Movement[], sessions: Awaited<ReturnType<typeof listSessions>>, ownIbans: Set<string>): Movement[] {
  const banks = sessions.map((s) => s.aspsp.name);
  const labels = sessions.flatMap((s) => s.accounts.map((a) => a.label));
  const own = new Map<string, RegExp | null>();
  return moves.map((m) => {
    const bank = m.account.split(", ")[0];
    if (!own.has(bank)) own.set(bank, ownPattern(bank, banks, labels));
    return { ...m, ...classifyMove(m.amount, m.party, null, ownIbans, own.get(bank), m.info?.text, bank) };
  });
}

// L'archivio è cominciato nel 2025: prima ci sono solo i file caricati
const ARCHIVE_SINCE = 2025;

/**
 * Tutta la storia, anche oltre i 13 mesi che leggono le altre pagine: archivio e file caricati. Solo per chi
 * guarda indietro (Il tuo anno, Report, Movimenti con "anche gli anni prima"). Nessuna lettura dalla banca.
 */
export const loadOlderMovements = cache(async function loadOlderMovements(): Promise<Movement[]> {
  const r = kv();
  if (!r) return [];
  const loadFrom = daysAgo(LOAD_DAYS);
  const before = new Date(Date.parse(loadFrom) - 86_400_000).toISOString().slice(0, 10);
  const sessions = await listSessions();
  const ownIbans = new Set(sessions.flatMap((s) => s.accounts.map((a) => a.iban?.replace(/\s/g, "").toUpperCase())).filter((x): x is string => !!x));
  const banks = sessions.map((s) => s.aspsp.name);
  const labels = sessions.flatMap((s) => s.accounts.map((a) => a.label));
  const accounts = sessions.flatMap((s) => s.accounts.map((a) => ({ bank: s.aspsp.name, uid: a.uid })));
  const years = yearsBetween(`${ARCHIVE_SINCE}-01-01`, loadFrom);
  const keys = accounts.flatMap((a) => years.map((y) => archiveKey(a.uid, y)));
  const [lists, manual, recent] = await Promise.all([keys.length ? r.mget<(Movement[] | null)[]>(...keys) : [], listManualMoves(), loadMovements(null)]);
  const archived = accounts.flatMap((a, i) => {
    const own = ownPattern(a.bank, banks, labels);
    return years
      .flatMap((_, j) => lists[i * years.length + j] ?? [])
      .filter((m) => m.date <= before && !m.info?.pending)
      .map((m): Movement => ({ ...m, toOwn: undefined, arrived: undefined, ...classifyMove(m.amount, m.party, m.counterIban ?? null, ownIbans, own, m.info?.text, a.bank) }));
  });
  const old = [...archived, ...manual.filter((m) => m.date <= before).map(asMovement)];
  const imported = await importedMoves([...recent.moves.filter((m) => !m.imported), ...old], "1990-01-01", before);
  return pairArrivals([...old, ...classifyImported(imported, sessions, ownIbans)]).sort((a, b) => b.date.localeCompare(a.date));
});

/** I movimenti recenti con in coda quelli più vecchi; se la storia non si legge restano i recenti. */
export async function withOlder(recent: Movement[]): Promise<Movement[]> {
  const older = await loadOlderMovements().catch(() => []);
  return older.length ? learnHome([...recent, ...older]) : recent;
}

/** Un movimento per id, tra quelli salvati: prima i recenti, poi tutta la storia. */
export async function findMovement(id: string): Promise<Movement | null> {
  return (await loadMovements(null)).moves.find((m) => m.id === id) ?? (await loadOlderMovements().catch(() => [])).find((m) => m.id === id) ?? null;
}

/**
 * Dopo un collegamento (SCA appena fatta) la banca concede di più: si dimentica cache e lettura lunga dei
 * conti indicati, così la prossima lettura chiede di nuovo 12 mesi.
 */
export async function resetHistoryRead(uids: string[]): Promise<void> {
  const r = kv();
  if (!r || !uids.length) return;
  await r.del(...uids.flatMap((u) => [`saldi:tx:${u}`, deepKey(u)]));
}

export async function clearMovementsCache(): Promise<void> {
  const r = kv();
  if (!r) return;
  const uids = (await listSessions()).flatMap((s) => s.accounts.map((a) => a.uid));
  if (uids.length) await r.del(...uids.map((u) => `saldi:tx:${u}`));
}
