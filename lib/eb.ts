import "server-only";
import { SignJWT, importPKCS8 } from "jose";
import { createPrivateKey, type KeyObject } from "node:crypto";

const API = process.env.EB_API_URL ?? "https://api.enablebanking.com";

export type Amount = { currency: string; amount: string };
export type Balance = {
  name: string;
  balance_amount: Amount;
  balance_type: string;
  reference_date?: string;
  last_change_date_time?: string;
};
export type Aspsp = {
  name: string;
  country: string;
  logo: string;
  bic?: string;
  beta: boolean;
  psu_types: string[];
  maximum_consent_validity: number;
};
export type AccountResource = {
  uid?: string;
  account_id?: { iban?: string; other?: { identification: string } };
  name?: string;
  details?: string;
  product?: string;
  currency: string;
  cash_account_type: string;
  identification_hash: string;
};

export class EbError extends Error {
  constructor(public status: number, public body: string) {
    super(`Enable Banking ${status}: ${body.slice(0, 300)}`);
  }
}

let cachedKey: CryptoKey | null = null;
let cachedJwt: { token: string; exp: number } | null = null;

async function privateKey(): Promise<CryptoKey> {
  if (cachedKey) return cachedKey;
  const raw = process.env.EB_PRIVATE_KEY;
  if (!raw) throw new Error("EB_PRIVATE_KEY non configurata");
  // Normalizza PKCS#1 ("BEGIN RSA PRIVATE KEY") in PKCS#8
  const pkcs8 = parsePrivateKey(raw).export({ type: "pkcs8", format: "pem" }).toString();
  cachedKey = await importPKCS8(pkcs8, "RS256");
  return cachedKey;
}

/**
 * Accetta la chiave in qualsiasi forma finisca in una env var: PEM con o senza "a capo"
 * (anche sostituiti da spazi o "\n" letterali), tra virgolette, PEM codificato in base64,
 * o solo il corpo base64 senza intestazioni.
 */
export function parsePrivateKey(raw: string): KeyObject {
  let text = raw.trim().replace(/^["']|["']$/g, "").replace(/\\n/g, "\n").replace(/\\r/g, "");
  if (!text.includes("-----BEGIN")) {
    const decoded = Buffer.from(text.replace(/\s+/g, ""), "base64").toString("utf8");
    if (decoded.includes("-----BEGIN")) text = decoded;
  }
  const m = text.match(/-----BEGIN ([A-Z ]+)-----([\s\S]*?)-----END \1-----/);
  const label = m?.[1] ?? "PRIVATE KEY";
  const body = (m ? m[2] : text).replace(/[^A-Za-z0-9+/=]/g, "");
  if (!body) throw new Error("EB_PRIVATE_KEY vuota o non valida");
  const pem = `-----BEGIN ${label}-----\n${body.match(/.{1,64}/g)!.join("\n")}\n-----END ${label}-----\n`;
  try {
    return createPrivateKey(pem);
  } catch {
    const der = Buffer.from(body, "base64");
    for (const type of ["pkcs8", "pkcs1"] as const) {
      try {
        return createPrivateKey({ key: der, format: "der", type });
      } catch {}
    }
    throw new Error("EB_PRIVATE_KEY non è una chiave privata RSA valida: incolla il contenuto completo del file .pem");
  }
}

async function apiJwt(): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  if (cachedJwt && cachedJwt.exp - 60 > now) return cachedJwt.token;
  const appId = process.env.EB_APP_ID;
  if (!appId) throw new Error("EB_APP_ID non configurata");
  const exp = now + 3600;
  const token = await new SignJWT({})
    .setProtectedHeader({ typ: "JWT", alg: "RS256", kid: appId })
    .setIssuer("enablebanking.com")
    .setAudience("api.enablebanking.com")
    .setIssuedAt(now)
    .setExpirationTime(exp)
    .sign(await privateKey());
  cachedJwt = { token, exp };
  return token;
}

export type PsuHeaders = Record<string, string>;

const EB_TIMEOUT_MS = Number(process.env.EB_TIMEOUT_SECONDS ?? 10) * 1000;

async function ebFetch<T>(path: string, init: RequestInit & { psu?: PsuHeaders } = {}): Promise<T> {
  const { psu, headers, ...rest } = init;
  const res = await fetch(API + path, {
    ...rest,
    headers: {
      Authorization: `Bearer ${await apiJwt()}`,
      Accept: "application/json",
      ...(rest.body ? { "Content-Type": "application/json" } : {}),
      ...(psu ?? {}),
      ...(headers ?? {}),
    },
    cache: "no-store",
    // Una banca lenta non deve bloccare la pagina: oltre il limite si usa l'ultima lettura salvata
    signal: rest.signal ?? AbortSignal.timeout(EB_TIMEOUT_MS),
  });
  const text = await res.text();
  if (!res.ok) throw new EbError(res.status, text);
  return JSON.parse(text) as T;
}

export async function listAspsps(country: string): Promise<Aspsp[]> {
  const data = await ebFetch<{ aspsps: Aspsp[] }>(
    `/aspsps?country=${encodeURIComponent(country)}&psu_type=personal&service=AIS`,
  );
  return data.aspsps.sort((a, b) => a.name.localeCompare(b.name));
}

export async function startAuth(params: {
  aspsp: { name: string; country: string };
  validUntil: Date;
  redirectUrl: string;
  state: string;
}): Promise<{ url: string; authorization_id: string }> {
  return ebFetch("/auth", {
    method: "POST",
    body: JSON.stringify({
      access: {
        valid_until: params.validUntil.toISOString(),
        balances: true,
        transactions: true,
      },
      aspsp: params.aspsp,
      state: params.state,
      redirect_url: params.redirectUrl,
      psu_type: "personal",
      language: "it",
    }),
  });
}

export async function authorizeSession(code: string): Promise<{
  session_id: string;
  accounts: AccountResource[];
  aspsp: { name: string; country: string };
  access: { valid_until: string };
}> {
  return ebFetch("/sessions", { method: "POST", body: JSON.stringify({ code }) });
}

export async function deleteSession(sessionId: string): Promise<void> {
  await ebFetch(`/sessions/${sessionId}`, { method: "DELETE" });
}

export async function getBalances(accountUid: string, psu?: PsuHeaders): Promise<Balance[]> {
  const data = await ebFetch<{ balances: Balance[] }>(`/accounts/${accountUid}/balances`, { psu });
  return data.balances;
}

// Ordine di preferenza: disponibile "in tempo reale" prima, poi contabile
const PREFERRED = ["ITAV", "CLAV", "XPCD", "ITBD", "CLBD", "VALU", "OPAV", "OPBD", "FWAV", "INFO", "OTHR", "PRCD"];

export function pickBalance(balances: Balance[]): Balance | undefined {
  return [...balances].sort(
    (a, b) =>
      (PREFERRED.indexOf(a.balance_type) + 100) % 100 - (PREFERRED.indexOf(b.balance_type) + 100) % 100,
  )[0];
}

export type PostalAddress = {
  street_name?: string;
  building_number?: string;
  post_code?: string;
  town_name?: string;
  country_sub_division?: string;
  country?: string;
  address_line?: string[] | null;
};
export type Party = { name?: string; postal_address?: PostalAddress | null };
export type Transaction = {
  entry_reference?: string;
  transaction_id?: string;
  transaction_amount: Amount;
  credit_debit_indicator: "CRDT" | "DBIT";
  status?: string; // BOOK = contabilizzato, PDNG = in attesa
  booking_date?: string;
  value_date?: string;
  transaction_date?: string;
  creditor?: Party | null;
  debtor?: Party | null;
  creditor_account?: { iban?: string } | null;
  debtor_account?: { iban?: string } | null;
  remittance_information?: string[] | null;
  bank_transaction_code?: { description?: string; code?: string; sub_code?: string } | null;
  merchant_category_code?: string;
  exchange_rate?: { exchange_rate?: string; instructed_amount?: Amount | null } | null;
  note?: string;
};

/** Movimenti dal `dateFrom` (YYYY-MM-DD), seguendo la paginazione della banca (al massimo 10 pagine). */
/** `maxPages`: uno storico di 12 mesi può arrivare in molte pagine. */
export async function getTransactions(accountUid: string, dateFrom: string, psu?: PsuHeaders, maxPages = 10): Promise<Transaction[]> {
  const out: Transaction[] = [];
  let key: string | undefined;
  for (let page = 0; page < maxPages; page++) {
    const qs = new URLSearchParams({ date_from: dateFrom, ...(key ? { continuation_key: key } : {}) });
    const data = await ebFetch<{ transactions?: Transaction[]; continuation_key?: string | null }>(`/accounts/${accountUid}/transactions?${qs}`, { psu });
    out.push(...(data.transactions ?? []));
    key = data.continuation_key ?? undefined;
    if (!key) break;
  }
  return out;
}

/* ---------- Bonifici (PIS) ---------- */

export type PaymentTypeInfo = {
  payment_type: string;
  psu_type?: string;
  currencies?: string[];
  max_transactions?: number;
  debtor_account_required?: boolean;
  creditor_name_required?: boolean;
  remittance_information_required?: boolean;
};
export type PisAspsp = { name: string; country: string; payments?: PaymentTypeInfo[] };

/** Banche di un paese che accettano bonifici via API, con i tipi supportati (SEPA, INST_SEPA…). */
export async function listPisAspsps(country: string): Promise<PisAspsp[]> {
  const data = await ebFetch<{ aspsps: PisAspsp[] }>(
    `/aspsps?country=${encodeURIComponent(country)}&psu_type=personal&service=PIS`,
  );
  return data.aspsps;
}

export type CreatedPayment = { payment_id: string; status: string; url: string };

export async function createPayment(body: unknown, psu?: PsuHeaders): Promise<CreatedPayment> {
  return ebFetch("/payments", { method: "POST", body: JSON.stringify(body), psu });
}

export type PaymentInfo = {
  payment_id: string;
  status: string;
  final_status: boolean;
  status_reason_information?: { status_reason_code: string; status_reason_description: string } | null;
};

export async function getPayment(paymentId: string): Promise<PaymentInfo> {
  return ebFetch(`/payments/${encodeURIComponent(paymentId)}`);
}
