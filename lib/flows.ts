/** Classificazione e somme mensili dei movimenti: logica pura (testata in flows.test.ts). */

import { extraPayByPeriod } from "./extra-pay";
import { CALENDAR, periodOf, type PeriodCfg } from "./period";

export type Kind = "in" | "out" | "invest" | "internal";

export type Movement = {
  id: string;
  date: string; // YYYY-MM-DD
  amount: number; // con segno: + entrata, − uscita
  currency: string;
  party: string; // controparte o descrizione
  account: string; // "Banca, conto"
  counterIban?: string | null;
  kind: Kind;
  info?: MoveInfo;
  /** Solo nei movimenti per le analisi (analysis.ts): importo vero sul conto, quando `amount` è la tua quota netta. */
  gross?: number;
  /** Solo nei movimenti per le analisi: le sue etichette e la categoria che gli danno (tag-store.ts). */
  tags?: string[];
  category?: string;
  /** Solo nei movimenti per le analisi: spesa una tantum (regali, viaggi…), fuori da medie, spesa abituale e avvisi. */
  oneOff?: boolean;
  /** Messo da parte su un tuo conto collegato (bonifico "per accantonamento"): i soldi restano nella liquidità. */
  toOwn?: true;
  /** Per un bonifico a un tuo conto: il giorno in cui arriva sull'altro conto (`pairArrivals`), se diverso. */
  arrived?: string;
  /** Bonifico a chi incassa l'affitto o altre spese di casa, saputo da un'altra causale (`learnHome`). */
  home?: true;
  /** Scritto a mano (manual-moves.ts), non letto da una banca. */
  manual?: true;
  /** Arrivato da un file della banca caricato a mano (import-moves.ts). */
  imported?: true;
  /** Prelievo di contanti finito sul conto Contanti (withdrawals.ts): i soldi hanno solo cambiato posto. */
  cash?: true;
};

/** Il resto di quello che dice la banca sul movimento, per la scheda di dettaglio (campi solo se presenti). */
export type MoveInfo = {
  text?: string; // causale completa
  code?: string; // tipo di operazione secondo la banca
  mcc?: string; // codice esercente ISO 18245
  opDate?: string; // data dell'operazione (per le carte: il giorno dell'acquisto)
  booked?: string; // data di contabilizzazione
  valueDate?: string; // data valuta
  pending?: boolean;
  town?: string;
  country?: string;
  address?: string;
  original?: { amount: number; currency: string; rate?: number }; // importo nella valuta dell'acquisto
  note?: string;
};

// Soldi spostati verso broker, salvadanai e risparmio: non sono spese, sono messi da parte
const INVEST =
  /scalable|trade ?republic|directa|degiro|fineco.*titoli|moneyfarm|revolut.*(invest|stock)|buon[oi] frutt|\bbfp\b|fondo pensione|cometa|fonte\b|investiment|salvadanaio|conto deposito|\bvault\b|\bpocket\b|round.?up/i;

// "Risparmio" da solo può essere un negozio ("Risparmio Casa"): vale accanto a un conto, un piano o un trasferimento
const SAVINGS = /\b(piano|conto|libretto|deposito|fondo|versamento|bonifico|giroconto|postagiro|trasferimento|accantonamento)\b.*\brisparmi|^\s*(il mio |i miei )?risparmi[o]?\s*$/i;

// Conti di un broker: la banca dà spesso solo l'importo, senza descrizione e perfino senza il segno giusto
const BROKER = /trade ?republic|scalable|degiro|directa|moneyfarm/i;
const YIELD = /interess|dividend|cedol|\binterest\b|\bzins/i;
const NO_NAME = /^\s*(movimento|savings? plan.*|sparplan.*|buy\b.*|sell\b.*|trade\b.*|order\b.*|execution\b.*|deposit|withdrawal|accepted.*)?\s*$/i;

const TRANSFER = /giroconto|ricarica|top.?up|trasferimento tra/i;
// Addebito diretto SEPA: se il creditore porta il tuo nome è un broker che preleva (piano di accumulo)
const DIRECT_DEBIT = /domiciliazione|addebito diretto|\bsdd\b|direct debit|lastschrift/i;
// Costi della banca su bonifici e addebiti: sono spese anche quando la descrizione contiene il tuo nome
const FEE = /^\s*(commissioni|commissione|spese)\b/i;
// Causale di un bonifico a te stesso che mette da parte ("per accantonamento", "risparmio")
const SET_ASIDE = /\baccant|\brisparmi/i;

/**
 * `own` riconosce i propri conti dal testo: nomi delle altre banche collegate (la ricarica Revolut da
 * BancoPosta appare come "PAGAMENTO POS Revolut**1640") e il nome dell'intestatario.
 * `text` è la causale intera (`party` è tagliato a 80 caratteri). Un giroconto in uscita con causale
 * di accantonamento conta come messo da parte; l'arrivo sull'altro conto resta giroconto, così non si conta due volte.
 */
export function classify(amount: number, party: string, counterIban: string | null, ownIbans: Set<string>, own?: RegExp | null, text?: string | null): Kind {
  return classifyMove(amount, party, counterIban, ownIbans, own, text).kind;
}

/** Come `classify`, con `toOwn` quando i soldi messi da parte sono andati su un tuo conto collegato. */
/** `bank`: la banca del conto; su quello di un broker un movimento senza nome è un investimento o un giroconto. */
export function classifyMove(amount: number, party: string, counterIban: string | null, ownIbans: Set<string>, own?: RegExp | null, text?: string | null, bank?: string): Pick<Movement, "kind" | "toOwn"> {
  const transfer = (): Pick<Movement, "kind" | "toOwn"> =>
    amount < 0 && !FEE.test(party) && SET_ASIDE.test(`${party} ${text ?? ""}`) ? { kind: "invest", toOwn: true } : { kind: "internal" };
  if (counterIban && ownIbans.has(counterIban.replace(/\s/g, "").toUpperCase())) return transfer();
  if (amount < 0 && FEE.test(party)) return { kind: "out" };
  if (amount < 0 && DIRECT_DEBIT.test(party) && own?.test(party)) return { kind: "invest" };
  if (TRANSFER.test(party) || own?.test(party)) return transfer();
  if (bank && BROKER.test(bank) && NO_NAME.test(party) && !YIELD.test(`${party} ${text ?? ""}`)) return { kind: amount < 0 ? "invest" : "internal" };
  if (amount < 0 && (INVEST.test(party) || SAVINGS.test(party))) return { kind: "invest" };
  return { kind: amount >= 0 ? "in" : "out" };
}

/**
 * Il risparmio è quello che metti da parte (broker, buoni, salvadanai, bonifici di accantonamento):
 * `saved` = `invested`, `rate` = risparmio / entrate. `balance` è quanto sale o scende il conto:
 * entrate − uscite − risparmio (negativo = hai usato soldi che c'erano già).
 */
export type MonthFlow = { month: string; income: number; spending: number; invested: number; saved: number; balance: number; rate: number | null; oneOff?: number; /** Tredicesima o quattordicesima, già dentro income. */ extra?: number };

/** Il giorno con cui un movimento conta nei mesi: per un bonifico a un tuo conto, quello in cui arriva. */
export const flowDate = (m: Movement) => m.arrived ?? m.date;

/** Somme per mese (solo EUR, senza giroconti), dal più vecchio. Con `p` i mesi sono quelli dei conti (es. dal 27 al 26). */
export function monthlyFlows(moves: Movement[], p: PeriodCfg = CALENDAR): MonthFlow[] {
  const map = new Map<string, MonthFlow>();
  for (const m of moves) {
    if (m.currency !== "EUR" || m.kind === "internal") continue;
    const key = periodOf(flowDate(m), p);
    const f = map.get(key) ?? { month: key, income: 0, spending: 0, invested: 0, saved: 0, balance: 0, rate: null };
    if (m.kind === "in") f.income += m.amount;
    else if (m.kind === "invest") f.invested -= m.amount;
    else {
      f.spending -= m.amount;
      if (m.oneOff) f.oneOff = (f.oneOff ?? 0) - m.amount;
    }
    map.set(key, f);
  }
  for (const [key, extra] of extraPayByPeriod(moves, p)) {
    const f = map.get(key);
    if (f) f.extra = extra;
  }
  return [...map.values()].map(withSaved).sort((a, b) => a.month.localeCompare(b.month));
}

/** Risparmio, conto e tasso dalle somme di entrate, uscite e messo da parte. */
export function withSaved<T extends { income: number; spending: number; invested: number }>(t: T): T & { saved: number; balance: number; rate: number | null } {
  return { ...t, saved: t.invested, balance: t.income - t.spending - t.invested, rate: t.income > 0 ? t.invested / t.income : null };
}

export type AverageMonth = { income: number; spending: number; saved: number; balance: number; months: number };

/**
 * Media sui mesi completi (escluso quello in corso e il primo, spesso parziale), senza le spese una tantum.
 * Con `usual` è il mese di sempre: le entrate senza mensilità in più, e il risparmio dei soli mesi in cui non
 * ce n'erano (quello di dicembre viene quasi tutto dalla tredicesima e non si ripete).
 */
export function averageMonth(flows: MonthFlow[], currentMonth: string, usual = false): AverageMonth | null {
  const full = flows.filter((f) => f.month < currentMonth).slice(1).slice(-3);
  const use = (full.length ? full : flows.filter((f) => f.month < currentMonth).slice(-3)).map((f) => (f.oneOff ? { ...f, spending: f.spending - f.oneOff, balance: f.balance + f.oneOff } : f));
  if (!use.length) return null;
  if (usual && use.some((f) => f.extra)) {
    const mean = (l: MonthFlow[], f: (x: MonthFlow) => number) => l.reduce((s, x) => s + f(x), 0) / l.length;
    const plain = use.filter((f) => !f.extra);
    const income = mean(use, (f) => f.income - (f.extra ?? 0)), spending = mean(use, (f) => f.spending);
    const saved = mean(plain.length ? plain : use, (f) => f.saved);
    return { income, spending, saved, balance: income - spending - saved, months: use.length };
  }
  const avg = (k: "income" | "spending" | "saved" | "balance") => use.reduce((s, f) => s + f[k], 0) / use.length;
  return { income: avg("income"), spending: avg("spending"), saved: avg("saved"), balance: avg("balance"), months: use.length };
}

/**
 * Il bonifico a un tuo conto parte da una banca e arriva all'altra un giorno o due dopo (BancoPosta il 26,
 * BBVA il 27): conta nel mese in cui arriva, così non salta da un mese all'altro. Si cerca l'arrivo
 * dello stesso importo su un altro conto entro 5 giorni; ogni arrivo vale per un solo bonifico.
 */
export function pairArrivals(moves: Movement[]): Movement[] {
  const used = new Set<string>();
  const arrivals = moves.filter((x) => x.kind === "internal" && x.amount > 0).sort((a, b) => a.date.localeCompare(b.date));
  const limit = (iso: string) => {
    const d = new Date(`${iso}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + 5);
    return d.toISOString().slice(0, 10);
  };
  // Dal bonifico più vecchio, così ognuno prende il primo arrivo dopo di sé
  const arrived = new Map<string, string>();
  for (const m of moves.filter((x) => x.toOwn && x.amount < 0).sort((a, b) => a.date.localeCompare(b.date))) {
    const to = limit(m.date);
    const hit = arrivals.find((x) => !used.has(x.id) && x.account !== m.account && x.currency === m.currency && Math.abs(x.amount + m.amount) < 0.005 && x.date >= m.date && x.date <= to);
    if (!hit) continue;
    used.add(hit.id);
    if (hit.date !== m.date) arrived.set(m.id, hit.date);
  }
  return moves.map((m) => (arrived.has(m.id) ? { ...m, arrived: arrived.get(m.id) } : m));
}

/** Dove vanno i soldi: uscite per controparte, dalla più grande. */
export function topSpending(moves: Movement[], since: string, n = 8): { party: string; total: number; count: number }[] {
  const map = new Map<string, { party: string; total: number; count: number }>();
  for (const m of moves) {
    if (m.kind !== "out" || m.date < since || m.currency !== "EUR") continue;
    const key = m.party.toLowerCase().replace(/\s+/g, " ").slice(0, 40);
    const cur = map.get(key) ?? { party: m.party.slice(0, 40), total: 0, count: 0 };
    cur.total -= m.amount;
    cur.count++;
    map.set(key, cur);
  }
  return [...map.values()].sort((a, b) => b.total - a.total).slice(0, n);
}

const escape = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const GENERIC = /conto|corrente|account|carta|card|deposito|risparmio|libretto|\d/i;

/**
 * Espressione per i movimenti verso i propri conti, vista da un conto della banca `bank`: i nomi delle
 * altre banche collegate e le etichette che sono nomi di persona (Revolut usa l'intestatario come nome del conto).
 */
export function ownPattern(bank: string, banks: string[], labels: string[]): RegExp | null {
  const firstWord = (b: string) => b.split(/[\s.]+/)[0];
  const others = banks.filter((b) => b !== bank).map(firstWord).filter((w) => w.length >= 4);
  // BancoPosta compare anche come "Poste"
  if (banks.some((b) => b !== bank && /bancoposta|poste/i.test(b))) others.push("Poste", "BancoPosta");
  const names = labels.filter((l) => /^\p{L}+(?: \p{L}+)+$/u.test(l.trim()) && !GENERIC.test(l)).map((l) => l.trim());
  // Le banche scrivono il nome anche al contrario ("ROSSI MARIO" sul bonifico ricevuto da BBVA)
  for (const n of [...names]) {
    const words = n.split(" ");
    if (words.length === 2) names.push(`${words[1]} ${words[0]}`);
  }
  const terms = [...new Set([...others, ...names])].map(escape);
  return terms.length ? new RegExp(`\\b(?:${terms.join("|")})`, "i") : null;
}
