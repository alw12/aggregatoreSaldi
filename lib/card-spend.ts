import type { Movement } from "./flows";
import { cardOf, channelOf, type Channel } from "./move-details";
import { CARD_BILL } from "./forecast";
import { displayParty } from "./party";
import { addMonths, CALENDAR, periodOf, type PeriodCfg } from "./period";

/**
 * Quanto si spende con ogni carta. Le banche non hanno un campo "carta": la si riconosce dalle
 * ultime 4 cifre scritte nella causale dei pagamenti ("PAGAMENTO POS … carta ****1234"). I pagamenti
 * con carta senza numero finiscono, se richiesto, in un gruppo per conto. Le carte di credito i cui
 * acquisti non passano dal conto (Amex, Nexi…) si vedono dagli addebiti dell'estratto conto.
 */

export type CardMonth = { key: string; spent: number };
export type CardMerchant = { name: string; amount: number; count: number };

export type CardSpend = {
  key: string; // ultime 4 cifre, oppure "conto:<conto>" per i pagamenti con carta senza numero
  last4: string | null;
  account: string; // il conto su cui la carta addebita più spesso
  months: CardMonth[]; // dal più vecchio; l'ultimo è il mese in corso
  current: number; // speso nel mese in corso, al netto dei rimborsi
  previous: number; // speso nel mese prima
  average: number | null; // media dei mesi interi prima di questo (fino a 3), da quando la carta si vede
  count: number; // pagamenti nel mese in corso
  refunds: number; // rimborsi arrivati sulla carta nel mese in corso
  cash: number; // prelievi nel mese in corso (non sono spese)
  online: number; // quanto del mese in corso è stato speso online
  top: CardMerchant[]; // dove hai speso di più nel mese in corso
  last: string; // ultimo uso
};

export type CardSpendOpts = {
  today: string;
  period?: PeriodCfg;
  span?: number; // mesi da mostrare, compreso quello in corso
  exclude?: Set<string>; // movimenti da non contare (stornati, "Non contare")
  withoutNumber?: boolean; // raggruppa per conto i pagamenti con carta senza numero
  linked?: Record<string, string>; // conto → ultime 4 cifre: la carta che paga da quel conto quando la banca non scrive il numero
};

const r2 = (n: number) => Math.round(n * 100) / 100;
const textOf = (m: Movement) => [m.info?.text, m.party].filter(Boolean).join(" · ");

/** I mesi da `span - 1` mesi fa a quello in corso. */
export function cardMonths(today: string, span: number, p: PeriodCfg = CALENDAR): string[] {
  const now = periodOf(today, p);
  return Array.from({ length: span }, (_, i) => addMonths(now, i - span + 1));
}

/** Un addebito dell'estratto conto di una carta di credito: non è una spesa fatta con la carta del conto. */
export const isCardBill = (m: Movement) => m.amount < 0 && !cardPurchase(m) && CARD_BILL.test(textOf(m));
// Un pagamento POS o online fatto con la carta del conto, anche se la causale nomina "carta di credito"
const cardPurchase = (m: Movement) => /pagamento pos|\bpos\b|acquisto|e-?commerce/i.test(textOf(m));

// Bonifici, F24, pagoPA e simili: sul conto collegato a una carta non sono pagamenti con la carta
const NOT_CARD = /bonific|\bsepa\b|\bsct\b|transfer|\bf24\b|stipendio|pagopa|\bmav\b|\brav\b|^to |^from |payment from/i;

/**
 * Con quale carta è stato pagato un movimento: le ultime 4 cifre scritte dalla banca, oppure la carta
 * collegata al conto (`linked`) quando la banca non le scrive (es. Revolut). Sul conto collegato contano
 * le uscite che non sono bonifici o addebiti diretti; le entrate solo se la banca dice che sono di carta.
 */
function cardKey(m: Movement, linked: Record<string, string> | undefined): { last4: string | null; channel: Channel } {
  const text = textOf(m);
  const { channel } = channelOf(`${text} ${m.info?.code ?? ""}`, m.info?.mcc);
  const last4 = cardOf(text);
  if (last4) return { last4, channel };
  const link = linked?.[m.account];
  if (!link || m.kind === "internal" || m.kind === "invest" || channel === "transfer" || channel === "debit" || NOT_CARD.test(text))
    return { last4: null, channel };
  if (channel === "unknown" && m.amount > 0) return { last4: null, channel };
  return { last4: link, channel };
}

/** Le ultime 4 cifre della carta con cui è stato pagato il movimento (vedi `cardKey`), o null. */
export function paidWithCard(m: Movement, linked?: Record<string, string>): string | null {
  return cardKey(m, linked).last4;
}

export function cardSpending(moves: Movement[], o: CardSpendOpts): CardSpend[] {
  const p = o.period ?? CALENDAR;
  const keys = cardMonths(o.today, o.span ?? 6, p);
  const now = keys.at(-1)!;
  const first = keys[0];
  type Acc = { last4: string | null; accounts: Map<string, number>; byMonth: Map<string, number>; firstUse: string; last: string;
    count: number; refunds: number; cash: number; online: number; merchants: Map<string, CardMerchant> };
  const groups = new Map<string, Acc>();

  for (const m of moves) {
    if (m.currency !== "EUR" || m.date > o.today || o.exclude?.has(m.id)) continue;
    if (m.kind === "internal" || m.kind === "invest" || isCardBill(m)) continue;
    const { last4, channel } = cardKey(m, o.linked);
    let key: string;
    if (last4) key = last4;
    else if (o.withoutNumber && (channel === "store" || channel === "online" || channel === "card" || channel === "atm")) key = `conto:${m.account}`;
    else continue;
    const month = periodOf(m.date, p);
    const g = groups.get(key) ?? { last4, accounts: new Map(), byMonth: new Map(), firstUse: m.date, last: m.date, count: 0, refunds: 0, cash: 0, online: 0, merchants: new Map() };
    groups.set(key, g);
    if (m.date < g.firstUse) g.firstUse = m.date;
    if (m.date > g.last) g.last = m.date;
    g.accounts.set(m.account, (g.accounts.get(m.account) ?? 0) + 1);
    if (month < first) continue;
    if (channel === "atm") {
      if (month === now && m.amount < 0) g.cash -= m.amount;
      continue;
    }
    // Uscite e rimborsi sulla stessa carta: il mese conta il netto
    g.byMonth.set(month, (g.byMonth.get(month) ?? 0) - m.amount);
    if (month !== now) continue;
    if (m.amount > 0) {
      g.refunds += m.amount;
      continue;
    }
    g.count++;
    if (channel === "online") g.online -= m.amount;
    const name = displayParty(m.party);
    const t = g.merchants.get(name) ?? { name, amount: 0, count: 0 };
    t.amount -= m.amount;
    t.count++;
    g.merchants.set(name, t);
  }

  const out: CardSpend[] = [];
  for (const [key, g] of groups) {
    const months = keys.map((k) => ({ key: k, spent: r2(Math.max(0, g.byMonth.get(k) ?? 0)) }));
    if (months.every((x) => x.spent === 0) && g.cash === 0) continue;
    // Media dei mesi interi già passati da quando la carta compare, al massimo gli ultimi 3
    const since = periodOf(g.firstUse, p);
    const full = months.slice(0, -1).filter((x) => x.key >= since).slice(-3);
    out.push({
      key,
      last4: g.last4,
      account: [...g.accounts].sort((a, b) => b[1] - a[1])[0][0],
      months,
      current: months.at(-1)!.spent,
      previous: months.at(-2)?.spent ?? 0,
      average: full.length ? r2(full.reduce((s, x) => s + x.spent, 0) / full.length) : null,
      count: g.count,
      refunds: r2(g.refunds),
      cash: r2(g.cash),
      online: r2(g.online),
      top: [...g.merchants.values()].map((t) => ({ ...t, amount: r2(t.amount) })).sort((a, b) => b.amount - a.amount).slice(0, 3),
      last: g.last,
    });
  }
  // Prima le carte con il numero, poi per speso nel mese, poi nel mese prima
  return out.sort((a, b) => Number(!a.last4) - Number(!b.last4) || b.current - a.current || b.previous - a.previous);
}

/** Le parole del nome di una carta che si cercano nella causale dell'addebito (es. "Amex" → American Express). */
function billPattern(name: string): RegExp | null {
  if (/amex|american/i.test(name)) return /american express|\bamex\b/i;
  if (/nexi|cartasi/i.test(name)) return /nexi|cartasi/i;
  if (/diners/i.test(name)) return /diners/i;
  const words = name.toLowerCase().split(/[^\p{L}\d]+/u).filter((w) => w.length >= 4 && !/^(carta|card|credito|oro|gold|platinum|aziendale|business|personale)$/.test(w));
  return words.length ? new RegExp(words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "i") : null;
}

export type CardBills = { id: string; months: CardMonth[]; last: { date: string; amount: number } | null; average: number | null };

/**
 * Gli addebiti dell'estratto conto di ogni carta di credito inserita a mano, mese per mese.
 * Un addebito va alla carta il cui nome (o le cui ultime 4 cifre) compare nella causale; con una sola
 * carta, tutti gli addebiti di carte di credito sono suoi.
 */
export function cardBills(
  moves: Movement[],
  cards: { id: string; name: string; last4: string | null }[],
  o: { today: string; period?: PeriodCfg; span?: number; exclude?: Set<string> },
): CardBills[] {
  const p = o.period ?? CALENDAR;
  const keys = cardMonths(o.today, o.span ?? 6, p);
  const pats = cards.map((c) => ({ id: c.id, last4: c.last4, re: billPattern(c.name) }));
  const acc = new Map(cards.map((c) => [c.id, { byMonth: new Map<string, number>(), last: null as { date: string; amount: number } | null, firstUse: null as string | null }]));
  for (const m of moves) {
    if (m.currency !== "EUR" || m.date > o.today || o.exclude?.has(m.id) || m.kind === "internal" || m.kind === "invest") continue;
    if (!isCardBill(m)) continue;
    const text = textOf(m);
    const named = pats.find((c) => (c.last4 && text.includes(c.last4)) || c.re?.test(text));
    const id = named?.id ?? (cards.length === 1 ? cards[0].id : null);
    if (!id) continue;
    const a = acc.get(id)!;
    const k = periodOf(m.date, p);
    a.byMonth.set(k, (a.byMonth.get(k) ?? 0) - m.amount);
    if (!a.last || m.date > a.last.date) a.last = { date: m.date, amount: r2(-m.amount) };
    if (!a.firstUse || m.date < a.firstUse) a.firstUse = m.date;
  }
  return cards.map((c) => {
    const a = acc.get(c.id)!;
    const months = keys.map((k) => ({ key: k, spent: r2(a.byMonth.get(k) ?? 0) }));
    const since = a.firstUse ? periodOf(a.firstUse, p) : null;
    const full = since ? months.slice(0, -1).filter((x) => x.key >= since).slice(-3) : [];
    return { id: c.id, months, last: a.last, average: full.length ? r2(full.reduce((s, x) => s + x.spent, 0) / full.length) : null };
  });
}

/**
 * Le carte che hai aggiunto tu (nome salvato per ultime 4 cifre) e che non si vedono ancora:
 * né nei pagamenti del periodo (`seen`) né tra le carte di credito inserite a mano.
 */
export function addedCards(
  names: Record<string, string>,
  seen: string[],
  credit: { last4: string | null }[],
): { last4: string; name: string }[] {
  const taken = new Set([...seen, ...credit.flatMap((c) => (c.last4 ? [c.last4] : []))]);
  return Object.entries(names)
    .filter(([last4, name]) => /^\d{4}$/.test(last4) && name.trim() && !taken.has(last4))
    .map(([last4, name]) => ({ last4, name }))
    .sort((a, b) => a.name.localeCompare(b.name, "it"));
}
