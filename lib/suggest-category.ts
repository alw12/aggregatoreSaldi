/**
 * Le spese finite in "Altro" e la categoria più probabile di ognuna, da confermare: prima il codice
 * dell'esercente, poi la causale, poi parole tipiche, poi le tue correzioni su nomi simili. Solo proposte:
 * niente cambia finché non le confermi. Logica pura (testata in suggest-category.test.ts).
 */
import { categorize, CATEGORIES, type CategoryKey, type CatOpts } from "./categories";
import type { Movement } from "./flows";
import { isWithdrawal } from "./withdrawals";
import { displayParty, partyKey } from "./party";

/** Codici esercente ISO 18245 → categoria. Solo quelli senza dubbi. */
const MCC: Record<string, CategoryKey> = {
  "4111": "trasporti", "4112": "trasporti", "4121": "trasporti", "4131": "trasporti", "4511": "trasporti", "4784": "trasporti", "5541": "trasporti", "5542": "trasporti", "5533": "trasporti", "7523": "trasporti", "7538": "trasporti", "7542": "trasporti", "7512": "trasporti",
  "4814": "casa", "4900": "casa", "5211": "casa", "5251": "casa", "5712": "casa", "5722": "casa",
  "4899": "abbonamenti", "5815": "abbonamenti", "5816": "abbonamenti", "5817": "abbonamenti", "5818": "abbonamenti", "5968": "abbonamenti", "7997": "abbonamenti",
  "5411": "spesa", "5422": "spesa", "5441": "spesa", "5451": "spesa", "5462": "spesa", "5499": "spesa",
  "5811": "ristoranti", "5812": "ristoranti", "5813": "ristoranti", "5814": "ristoranti",
  "5912": "salute", "5975": "salute", "5976": "salute", "5977": "salute", "7230": "salute", "7298": "salute", "8011": "salute", "8021": "salute", "8042": "salute", "8043": "salute", "8062": "salute", "8071": "salute", "8099": "salute",
  "5311": "shopping", "5331": "shopping", "5611": "shopping", "5621": "shopping", "5641": "shopping", "5651": "shopping", "5661": "shopping", "5691": "shopping", "5699": "shopping", "5732": "shopping", "5941": "shopping", "5942": "shopping", "5944": "shopping", "5945": "shopping", "5999": "shopping",
};

/** Parole che non bastano per una regola automatica, ma sì per una proposta. */
const WORDS: [CategoryKey, RegExp][] = [
  ["abbonamenti", /subscription|abbonament|premium|membership|hosting/i],
  ["ristoranti", /enoteca|paninoteca|gastronomi|bracer|\bgrill\b|ramen|cocktail|lounge|coffee|\bfood\b|mensa\b|\bwine\b|creperi|spritz|tavern|locanda|chiosco|focacc|yogurt/i],
  ["spesa", /frutta|verdura|pescheri|biologic|cantina|salumeri|caseifici|drogheria|discount/i],
  ["trasporti", /parking|\bsosta\b|garage|autolavagg|car ?wash|stazione di servizio|noleggi|\brent\b|ricambi|aeroport|traghett|funivi|monopattin/i],
  ["salute", /\bdott\.?(ssa)?\b|studio medic|studio dent|laboratorio anal|erborister|\bnails?\b|beauty|\bhair\b|capelli|massagg|psicolog|nutrizion/i],
  ["casa", /ferramenta|idraulic|elettricist|arredament|\bmobili\b|casaling|tappezz|serrament|vivaio|fai da te/i],
  ["shopping", /libreria|cartoleri|abbigliament|calzatur|scarpe|gioielleri|orologeri|intimo|\bsport\b|giocattol|elettronic|\bstore\b|\boutlet\b|boutique|tabacc/i],
];

export type Guess = { category: CategoryKey; why: string };

/** Parole del nome abbastanza lunghe da distinguere qualcuno. */
const tokens = (party: string) => partyKey(party).split(" ").filter((w) => w.length >= 5);

/** Prima parola del nome → categoria, dai soli negozi corretti da te e solo se dicono tutti la stessa cosa. */
export function learnWords(cat: CatOpts): Map<string, CategoryKey> {
  const seen = new Map<string, Set<CategoryKey>>();
  for (const [key, category] of Object.entries(cat.rules ?? {})) {
    if (category === "altro" || !(category in CATEGORIES)) continue;
    const word = key.split(" ").find((w) => w.length >= 5);
    if (word) seen.set(word, (seen.get(word) ?? new Set()).add(category));
  }
  return new Map([...seen].flatMap(([w, s]) => (s.size === 1 ? [[w, [...s][0]] as const] : [])));
}

export function guessCategory(m: Movement, learned: Map<string, CategoryKey> = new Map()): Guess | null {
  const mcc = m.info?.mcc;
  if (mcc && MCC[mcc]) return { category: MCC[mcc], why: "dal tipo di negozio che indica la banca" };
  const text = m.info?.text;
  if (text) {
    const c = categorize({ party: text, amount: m.amount, currency: m.currency });
    // "banca" si legge dall'inizio della causale: qui direbbe solo com'è scritto il pagamento
    if (c !== "altro" && c !== "banca") return { category: c, why: "dalla causale" };
  }
  const own = tokens(m.party).find((w) => learned.has(w));
  if (own) return { category: learned.get(own)!, why: `come le altre spese “${own}” che hai corretto` };
  for (const [category, re] of WORDS) {
    const hit = `${m.party} ${text ?? ""}`.match(re)?.[0];
    if (hit) return { category, why: `dal nome: “${hit.trim().toLowerCase()}”` };
  }
  return null;
}

export type Unsorted = { key: string; party: string; name: string; total: number; count: number; last: string; guess: Guess | null };

/** I negozi in "Altro" senza una tua scelta, da quello che pesa di più. Chi hai lasciato in Altro apposta non torna. */
export function unsortedParties(moves: Movement[], cat: CatOpts, since: string): { list: Unsorted[]; total: number; nameless: number } {
  const learned = learnWords(cat);
  const map = new Map<string, Unsorted>();
  let total = 0, nameless = 0;
  for (const m of [...moves].sort((a, b) => b.date.localeCompare(a.date))) {
    if (m.kind !== "out" || m.currency !== "EUR" || m.amount >= 0 || m.date < since || isWithdrawal(m) || categorize(m, cat) !== "altro") continue; // un prelievo non è un negozio
    const key = partyKey(m.party);
    if (key && cat.rules?.[key] === "altro") continue;
    if ((cat.patterns ?? []).length && categorize(m, { ...cat, patterns: [] }) !== "altro") continue; // messo in Altro da una tua regola
    total -= m.amount;
    if (!key) {
      nameless++;
      continue;
    }
    const cur = map.get(key) ?? { key, party: m.party, name: displayParty(m.party), total: 0, count: 0, last: m.date, guess: null };
    cur.total -= m.amount;
    cur.count++;
    cur.guess ??= guessCategory(m, learned);
    map.set(key, cur);
  }
  return { list: [...map.values()].sort((a, b) => b.total - a.total), total, nameless };
}
