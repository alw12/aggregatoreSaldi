import "server-only";
import { EbError, getTransactions, type PsuHeaders, type Transaction } from "./eb";
import { listSessions, redis } from "./store";
import { classify, ownPattern, type MoveInfo, type Movement } from "./flows";
import { applyLoanPayments } from "./debts";
import { recordDeductions } from "./deductions-store";

/** Movimenti di tutti i conti collegati, ultimi ~4 mesi, con cache di 6 ore (le banche limitano le letture). */

const TTL = 6 * 3600;
// Alcune banche (es. BancoPosta, BBVA) rifiutano con 422 un periodo più lungo di quanto concedono senza nuova SCA:
// si riprova con finestre più corte
const WINDOWS = [120, 89, 30];

const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

async function fetchWithShorterWindows(uid: string, psu: PsuHeaders): Promise<Transaction[]> {
  let last: unknown;
  for (const days of WINDOWS) {
    try {
      return await getTransactions(uid, daysAgo(days), psu);
    } catch (e) {
      last = e;
      if (!(e instanceof EbError && e.status === 422)) throw e;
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

type Cached = { fetchedAt: string; moves: Movement[] };

/** `psu` vuoto = nessuna lettura dalla banca, solo cache (per non consumare il limite giornaliero). */
export async function loadMovements(psu: PsuHeaders | null): Promise<MovementsResult> {
  const r = redis();
  const sessions = (await listSessions()).filter((s) => new Date(s.validUntil).getTime() > Date.now());
  const ownIbans = new Set(sessions.flatMap((s) => s.accounts.map((a) => a.iban?.replace(/\s/g, "").toUpperCase())).filter((x): x is string => !!x));
  const bankNames = sessions.map((s) => s.aspsp.name);
  const labels = sessions.flatMap((s) => s.accounts.map((a) => a.label));
  const errors: string[] = [];
  const stamps: string[] = [];

  const lists = await Promise.all(
    sessions.flatMap((s) =>
      s.accounts.map(async (a): Promise<Movement[]> => {
        const key = `saldi:tx:${a.uid}`;
        const cached = r ? await r.get<Cached>(key) : null;
        const own = ownPattern(s.aspsp.name, bankNames, labels);
        // La classificazione si rifà a ogni lettura: cambia se colleghi o scolleghi una banca
        const reclassify = (moves: Movement[]) => moves.map((m) => ({ ...m, kind: classify(m.amount, m.party, m.counterIban ?? null, ownIbans, own) }));
        if (cached) {
          stamps.push(cached.fetchedAt);
          return reclassify(cached.moves);
        }
        if (!psu) return [];
        try {
          const txs = await fetchWithShorterWindows(a.uid, psu);
          const account = `${s.aspsp.name}, ${a.label}`;
          const moves = txs
            .filter((t) => t.status !== "RJCT")
            .map((t, i): Movement => {
              const amount = Number(t.transaction_amount.amount) * (t.credit_debit_indicator === "DBIT" ? -1 : 1);
              const counterIban = (t.credit_debit_indicator === "DBIT" ? t.creditor_account?.iban : t.debtor_account?.iban) ?? null;
              const party = partyOf(t);
              return {
                id: `${a.uid}:${t.entry_reference ?? t.transaction_id ?? i}`,
                date: t.booking_date ?? t.value_date ?? t.transaction_date ?? daysAgo(0),
                amount,
                currency: t.transaction_amount.currency,
                party,
                account,
                counterIban,
                kind: classify(amount, party, counterIban, ownIbans, own),
                info: infoOf(t),
              };
            });
          const value: Cached = { fetchedAt: new Date().toISOString(), moves };
          if (r) await r.set(key, value, { ex: TTL });
          stamps.push(value.fetchedAt);
          return moves;
        } catch (e) {
          errors.push(`${s.aspsp.name} ${a.label}: ${describe(e)}`);
          return [];
        }
      }),
    ),
  );
  const moves = lists.flat().sort((a, b) => b.date.localeCompare(a.date));
  // Le rate dei prestiti con "scala in automatico" vengono tolte dal debito appena compaiono
  await applyLoanPayments(moves).catch(() => 0);
  // Le spese detraibili si salvano per anno: la banca dà solo gli ultimi mesi, il 730 vuole l'anno intero
  await recordDeductions(moves).catch(() => 0);
  return { moves, errors, fetchedAt: stamps.sort()[0] ?? null };
}

export async function clearMovementsCache(): Promise<void> {
  const r = redis();
  if (!r) return;
  const uids = (await listSessions()).flatMap((s) => s.accounts.map((a) => a.uid));
  if (uids.length) await r.del(...uids.map((u) => `saldi:tx:${u}`));
}
