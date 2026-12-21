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
