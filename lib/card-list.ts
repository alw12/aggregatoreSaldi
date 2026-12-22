/**
 * L'elenco delle carte di /carte: quelle di credito inserite a mano, quelle viste nei pagamenti e quelle aggiunte
 * in attesa del primo pagamento, ognuna una volta sola. Logica pura (testata in card-list.test.ts).
 */
import type { Movement } from "./flows";
import type { PeriodCfg } from "./period";
import type { CreditCardView } from "./cards";
import { addedCards, cardBills, type CardBills, type CardSpend } from "./card-spend";

export type CardEntry = {
  /** Nell'indirizzo del dettaglio (/carte/<slug>): l'id per una carta di credito, le ultime 4 cifre per le altre. */
  slug: string;
  name: string;
  /** Il nome l'hai dato tu alle ultime 4 cifre. */
  named: boolean;
  last4: string | null;
  /** Posizione nell'elenco: decide il colore, uguale nell'elenco e nel dettaglio. */
  i: number;
  credit: CreditCardView | null;
  /** I pagamenti con le cifre della carta; null se non se ne è ancora visto nessuno. */
  spend: CardSpend | null;
  /** Gli addebiti dell'estratto conto, per una carta di credito che non si vede nei pagamenti. */
  bills: CardBills | null;
  linkedTo: string | null;
};

export const bankOf = (account: string) => account.split(",")[0].trim();

export function buildCards(o: {
  credit: CreditCardView[];
  spend: CardSpend[];
  names: Record<string, string>;
  links: Record<string, string>;
  moves: Movement[];
  today: string;
  period?: PeriodCfg;
  exclude?: Set<string>;
}): CardEntry[] {
  const { credit, names, links } = o;
  const numbered = o.spend.filter((s) => s.last4);
  const seen = (c: CreditCardView) => (c.last4 ? (numbered.find((s) => s.last4 === c.last4) ?? null) : null);
  const bills = cardBills(o.moves, credit.filter((c) => !seen(c)), { today: o.today, period: o.period, exclude: o.exclude });
  const list: Omit<CardEntry, "i">[] = [
    ...credit.map((c) => {
      const spend = seen(c);
      const label = spend ? names[c.last4!] : undefined;
      return { slug: c.id, name: label || c.name, named: !!label, last4: c.last4, credit: c, spend, bills: bills.find((b) => b.id === c.id) ?? null, linkedTo: (c.last4 && links[c.last4]) || null };
    }),
    ...numbered
      .filter((s) => !credit.some((c) => c.last4 === s.last4))
      .map((s) => ({ slug: s.last4!, name: names[s.last4!] || bankOf(s.account), named: !!names[s.last4!], last4: s.last4!, credit: null, spend: s, bills: null, linkedTo: links[s.last4!] || null })),
    ...addedCards(names, numbered.map((s) => s.last4!), credit).map((a) => ({
      slug: a.last4, name: a.name, named: true, last4: a.last4, credit: null, spend: null, bills: null, linkedTo: links[a.last4] || null,
    })),
  ];
  return list.map((c, i) => ({ ...c, i }));
}

/** La carta di un indirizzo: per id o, da link e moduli che conoscono solo quelle, per ultime 4 cifre. */
export const findCard = (cards: CardEntry[], slug: string) => cards.find((c) => c.slug === slug) ?? cards.find((c) => c.last4 === slug) ?? null;
