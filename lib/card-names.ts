import "server-only";
import { kv } from "./store";

/** Nomi dati alle carte riconosciute dai movimenti, per ultime 4 cifre (es. "4821" → "Bancomat Intesa"). */
const KEY = "saldi:card-names";

export async function listCardNames(): Promise<Record<string, string>> {
  const r = kv();
  if (!r) return {};
  return (await r.hgetall<Record<string, string>>(KEY)) ?? {};
}

export async function setCardName(last4: string, name: string): Promise<void> {
  const r = kv();
  if (!r) throw new Error("Storage non configurato");
  if (name) await r.hset(KEY, { [last4]: name });
  else await r.hdel(KEY, last4);
}

/** Il conto da cui paga una carta, quando la banca non scrive le sue cifre (es. Revolut): ultime 4 cifre → "Banca, conto". */
const ACCOUNTS = "saldi:card-accounts";

export async function listCardAccounts(): Promise<Record<string, string>> {
  const r = kv();
  if (!r) return {};
  return (await r.hgetall<Record<string, string>>(ACCOUNTS)) ?? {};
}

export async function setCardAccount(last4: string, account: string): Promise<void> {
  const r = kv();
  if (!r) throw new Error("Storage non configurato");
  if (account) await r.hset(ACCOUNTS, { [last4]: account });
  else await r.hdel(ACCOUNTS, last4);
}

/** Da conto a carta, per il calcolo dello speso: un conto paga con una carta sola. */
export function linkedAccounts(accounts: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [last4, account] of Object.entries(accounts)) if (/^\d{4}$/.test(last4) && account && !out[account]) out[account] = last4;
  return out;
}
