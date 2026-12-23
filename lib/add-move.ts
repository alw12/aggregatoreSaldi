import "server-only";
import { autoCategory, CATEGORIES, categorize, type CategoryKey, type CatOpts } from "./categories";
import { setCatRule } from "./cat-store";
import type { Kind } from "./flows";
import { saveManualAccount, type ManualAccount } from "./manual";
import { listManualMoves, MANUAL_PREFIX, saveManualMove, type ManualMove } from "./manual-moves";
import { partyKey } from "./party";
import { tagTripSpends } from "./trip-store";
import { todayRome } from "./history";

/** Senza conto manuale: il nome che compare come conto del movimento. */
export const NO_ACCOUNT = "A mano";
const r2 = (n: number) => Math.round(n * 100) / 100;

export class SameMoveError extends Error {
  constructor(public id: string) {
    super("C’è già un movimento uguale in questo giorno");
  }
}

export type NewMove = {
  date: string;
  amount: number;
  party: string;
  kind: Kind;
  account: ManualAccount | null;
  updateBalance: boolean;
  note?: string;
  category?: CategoryKey;
  /** Scrivilo anche se ce n'è già uno uguale. */
  twice?: boolean;
};

/**
 * Scrive un movimento a mano, già controllato da chi chiama (pagina "Aggiungi spesa" o connettore di Claude):
 * saldo del conto, categoria della controparte ed etichetta del viaggio in corso.
 */
export async function addManualMove(n: NewMove, cat: () => Promise<CatOpts>) {
  if (!n.twice) {
    const same = (await listManualMoves()).find((m) => m.date === n.date && m.amount === n.amount && partyKey(m.party) === partyKey(n.party));
    if (same) throw new SameMoveError(same.id);
  }
  const note = n.note?.slice(0, 140);
  const acc = n.account;
  const move: ManualMove = {
    id: `${MANUAL_PREFIX}${crypto.randomUUID()}`,
    date: n.date,
    amount: n.amount,
    currency: acc?.currency ?? "EUR",
    party: n.party,
    account: acc?.name ?? NO_ACCOUNT,
    kind: n.kind,
    ...(note ? { info: { note } } : {}),
    manual: true,
    createdAt: new Date().toISOString(),
    ...(n.updateBalance && acc ? { balanceOf: acc.id } : {}),
  };
  await saveManualMove(move);
  let balance: { conto: string; prima: number; adesso: number } | null = null;
  if (n.updateBalance && acc) {
    const after = r2(acc.amount + n.amount);
    await saveManualAccount({ ...acc, amount: after, updatedAt: new Date().toISOString() });
    balance = { conto: acc.name, prima: r2(acc.amount), adesso: after };
  }
  let category: string | null = null;
  if (n.kind === "out") {
    const opts = await cat();
    const pk = partyKey(n.party);
    if (n.category && pk) await setCatRule(pk, n.category === autoCategory(move, opts) ? null : n.category);
    category = CATEGORIES[n.category && pk ? n.category : categorize(move, opts)].label;
  }
  // Modalità viaggio: anche la spesa scritta a mano prende l'etichetta del viaggio
  const trip = (await tagTripSpends([move], todayRome()).catch(() => 0)) > 0;
  return { move, balance, category, trip };
}
