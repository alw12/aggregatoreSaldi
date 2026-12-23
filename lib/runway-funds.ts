/**
 * Su quali soldi si calcolano i mesi di autonomia: tutta la liquidità (tolto quello che addebiteranno le carte)
 * o un solo conto, per esempio il conto emergenze. Logica pura (testata in runway-funds.test.ts).
 */

import type { Overview } from "./overview";
import { runway, type Runway } from "./budget";
import type { Movement } from "./flows";
import type { PeriodCfg } from "./period";

/** `name` è quello dei movimenti ("Banca, conto"); `label` quello da mostrare, col nome scelto da te. */
export type FundAccount = { id: string; name: string; label: string; amount: number };

/** I conti in euro con un saldo: quelli delle banche ("Banca, conto") e quelli inseriti a mano (id "m:…"). */
export function liquidAccounts(o: Pick<Overview, "banks" | "manual">): FundAccount[] {
  return [
    ...o.banks.flatMap((b) => b.accounts.filter((a) => a.currency === "EUR" && a.amount !== null).map((a) => ({ id: a.uid, name: `${b.bank}, ${a.label}`, label: `${b.bank}, ${a.nick ?? a.label}`, amount: a.amount ?? 0 }))),
    ...o.manual.filter((a) => a.currency === "EUR").map((a) => ({ id: `m:${a.id}`, name: a.name, label: a.name, amount: a.amount })),
  ];
}

export type RunwayFunds = {
  /** Soldi disponibili prima di togliere le carte. */
  cash: number;
  /** Addebiti delle carte da togliere: solo sulla liquidità intera (le carte non pagano dal conto emergenze). */
  owed: number;
  /** Il conto scelto, o null per tutta la liquidità. */
  account: FundAccount | null;
  /** C'era un conto scelto ma ora non si trova (chiuso, non letto): si usa tutta la liquidità. */
  missing: boolean;
};

export function runwayFunds(accounts: FundAccount[], cash: number, owed: number, chosen: string | null | undefined): RunwayFunds {
  if (!chosen) return { cash, owed, account: null, missing: false };
  const account = accounts.find((a) => a.id === chosen) ?? null;
  return account ? { cash: account.amount, owed: 0, account, missing: false } : { cash, owed, account: null, missing: true };
}

export type RunwayOn = Runway & { account: FundAccount | null; missing: boolean };

/** Mesi di autonomia sui soldi scelti; le spese medie sono sempre quelle di tutti i conti. */
export function runwayOn(f: RunwayFunds, moves: Movement[], today: string, p?: PeriodCfg): RunwayOn | null {
  const r = runway(f.cash, f.owed, moves, today, p);
  return r ? { ...r, account: f.account, missing: f.missing } : null;
}

/** Autonomia dalla panoramica: liquidità o il conto scelto in Budget. */
export const overviewRunway = (o: Overview, today: string, p?: PeriodCfg) =>
  runwayOn(runwayFunds(liquidAccounts(o), o.totals.cash, o.totals.cards, o.budget.runwayAccount), o.moves, today, p);
