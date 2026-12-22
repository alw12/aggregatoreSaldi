import { headers } from "next/headers";
import { psuHeadersFrom } from "@/lib/data";
import { hasStore, listSessions } from "@/lib/store";
import { loadMovements } from "@/lib/transactions";
import type { Movement } from "@/lib/flows";
import { todayRome } from "@/lib/history";
import { getBudget } from "@/lib/budget-store";
import { periodCfg } from "@/lib/period";
import { loadTagStore } from "@/lib/tag-store";
import { resolveTags } from "@/lib/tags";
import { reversals } from "@/lib/analysis";
import { loadCards, type CreditCardView } from "@/lib/cards";
import { linkedAccounts, listCardAccounts, listCardNames } from "@/lib/card-names";
import { cardMonths, cardSpending, type CardSpend } from "@/lib/card-spend";
import { buildCards, type CardEntry } from "@/lib/card-list";

export type CardsData = {
  cards: CardEntry[];
  /** Pagamenti con carta di cui la banca non scrive le cifre, divisi per conto. */
  unnumbered: CardSpend[];
  /** I conti da cui può pagare una carta. */
  accounts: string[];
  /** Mese dei conti in corso e quello prima (YYYY-MM). */
  now: string;
  prev: string;
  /** Mesi letti: per dire "negli ultimi N mesi". */
  span: number;
  hasBanks: boolean;
  error: string | null;
};

/** Tutte le carte, di credito e di debito, per l'elenco e per il dettaglio di una. */
export async function loadCardsData(): Promise<CardsData> {
  const today = todayRome();
  const errors: string[] = [];
  const failed = (e: unknown) => void errors.push(e instanceof Error ? e.message : String(e));
  let credit: CreditCardView[] = [];
  let moves: Movement[] = [];
  let hasBanks = false;
  let names: Record<string, string> = {};
  let links: Record<string, string> = {};
  let exclude = new Set<string>();
  let p = periodCfg(null);
  if (hasStore()) {
    const psu = psuHeadersFrom(await headers());
    // Se le banche non rispondono, le carte inserite a mano si vedono e si aggiornano lo stesso
    await Promise.all([
      loadCards().then((c) => void (credit = c)).catch(failed),
      listCardNames().then((n) => void (names = n)).catch(() => {}),
      listCardAccounts().then((a) => void (links = a)).catch(() => {}),
      getBudget().then((b) => void (p = periodCfg(b))).catch(() => {}),
      (async () => {
        hasBanks = (await listSessions()).length > 0;
        if (!hasBanks) return;
        const [data, tags] = await Promise.all([loadMovements(psu), loadTagStore().catch(() => ({}))]);
        moves = data.moves;
        // Stornati e segnati "Non contare" restano fuori, come nel resto dell'app
        exclude = new Set(reversals(moves, resolveTags(moves, tags)).keys());
      })().catch(failed),
    ]);
  }
  // Le carte collegate a un conto prendono i pagamenti di quel conto senza numero (es. Revolut)
  const spend = cardSpending(moves, { today, period: p, exclude, withoutNumber: true, linked: linkedAccounts(links) });
  const months = spend[0]?.months.map((m) => m.key) ?? cardMonths(today, 6, p);
  return {
    cards: buildCards({ credit, spend, names, links, moves, today, period: p, exclude }),
    unnumbered: spend.filter((c) => !c.last4),
    accounts: [...new Set(moves.filter((m) => !m.manual).map((m) => m.account))].sort((a, b) => a.localeCompare(b, "it")),
    now: months.at(-1)!,
    prev: months.at(-2)!,
    span: months.length,
    hasBanks,
    error: errors.length ? [...new Set(errors)].join("; ") : null,
  };
}
