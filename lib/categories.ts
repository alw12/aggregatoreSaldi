/** Categorie di spesa riconosciute dal nome della controparte: logica pura (testata in categories.test.ts). */

import type { Movement } from "./flows";
import { isInstallment } from "./loan-payments";
import { displayParty, partyKey, payeeOf, sameKey } from "./party";

export type BuiltinKey = "rate" | "casa" | "abbonamenti" | "spesa" | "ristoranti" | "trasporti" | "salute" | "shopping" | "banca" | "altro";
/** Le categorie personalizzate hanno la chiave che comincia con "x_" (es. "x_caffe"). */
export type CategoryKey = BuiltinKey | `x_${string}`;
export type CategoryInfo = { label: string; color: number };

/**
 * `color` è fisso per categoria (--c1…--c8, 0 = grigio): il colore segue la voce, non la posizione nel grafico.
 * Le categorie personalizzate si aggiungono qui con `registerCategories` quando si leggono da Redis.
 */
export const CATEGORIES: Record<CategoryKey, CategoryInfo> = {
  spesa: { label: "Spesa", color: 1 },
  ristoranti: { label: "Ristoranti e bar", color: 2 },
  trasporti: { label: "Trasporti e auto", color: 3 },
  casa: { label: "Casa e bollette", color: 4 },
  abbonamenti: { label: "Abbonamenti", color: 5 },
  salute: { label: "Salute e cura", color: 6 },
  shopping: { label: "Shopping", color: 7 },
  rate: { label: "Rate e prestiti", color: 8 },
  banca: { label: "Costi bancari", color: 0 },
  altro: { label: "Altro", color: 0 },
} as Record<CategoryKey, CategoryInfo>;

export const BUILTIN_KEYS = Object.keys(CATEGORIES) as BuiltinKey[];

/** Tutte le categorie conosciute adesso: quelle di Saldi più le personalizzate registrate. */
export const categoryKeys = () => Object.keys(CATEGORIES) as CategoryKey[];

/** Aggiunge (o aggiorna) le categorie personalizzate e toglie quelle che non ci sono più. */
export function registerCategories(custom: Record<string, CategoryInfo>): void {
  for (const k of Object.keys(CATEGORIES)) if (k.startsWith("x_") && !(k in custom)) delete CATEGORIES[k as CategoryKey];
  for (const [k, v] of Object.entries(custom)) if (k.startsWith("x_") && v?.label) CATEGORIES[k as CategoryKey] = { label: v.label, color: v.color ?? 0 };
}

/** Chiave di una categoria personalizzata dal nome: "Caffè" → "x_caffe". */
export function customKey(label: string): CategoryKey {
  const slug = label
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 30);
  return `x_${slug || "categoria"}`;
}

/** Voci di costo dei conti correnti, riconosciute dalla descrizione (anche in costo-conti.ts). */
export const BANK_COST =
  /^\s*(canone( mensile)?( del)? conto|canone (carta|mensile)|commission[ei]\b|spese (di )?(tenuta|gestione|invio|liquidazione|bonifico|operazion)|imposta di bollo|bollo (e\/?c|conto|dossier|su)|competenze|costo (carta|bonifico|prelievo)|prelievo .*commission)/i;

// L'ordine conta: "Eni Plenitude" è una bolletta, non benzina; "Amazon Prime" un abbonamento, non shopping
const RULES: [CategoryKey, RegExp][] = [
  // Costi della banca: canone, commissioni, bolli, spese di tenuta e prelievi (prima di tutto: "COMMISSIONI BONIFICO A Mario" non è Mario)
  ["banca", BANK_COST],
  ["rate", /finanziament|prestito|\brata\b|\brate\b|mutuo|\bagos\b|findomestic|compass|cofidis|santander|fca ?bank|ca auto ?bank|stellantis fin|volkswagen (bank|fin)|bmw bank|mercedes.?benz (bank|fin)|toyota fin|renault (bank|fin)|ycredit|klarna|scalapay|pagodil/i],
  ["casa", /laundry|lavanderi|alpsim|utenze|\benel\b|\ba2a\b|\biren\b|\bhera\b|edison|\be\.?on\b|sorgenia|\bacea\b|illumia|octopus|plenitude|servizio elettrico|acquedott|\btari\b|condomin|affitto|locazion|\btim\b|telecom|vodafone|wind ?tre|iliad|fastweb|ho\.? ?mobile|very mobile|\bkena\b|\bsky\b|linkem|eolo\b/i],
  ["abbonamenti", /netflix|spotify|disney|prime video|amazon prime|apple\.com|itunes|icloud|google (one|storage|play)|youtube|\bdazn\b|now ?tv|chatgpt|openai|anthropic|claude\.ai|patreon|xbox|playstation|nintendo|audible|microsoft|adobe|dropbox|palestra|\bgym\b|fitness|mcfit|virgin active/i],
  ["spesa", /micasa|ne\. ?group|goodgame|tosano|\bcrf\b|esselunga|unicoop|\bcoop\b|conad|carrefour|\blidl\b|eurospin|\bpam\b|despar|\baldi\b|\bpenny\b|\bmd\b|\biper|tigros|bennet|famila|\bsimply\b|\bcrai\b|todis|naturasi|supermerc|\bmarket\b|alimentari|\bsigma\b|\bunes\b|il gigante|panific|macelleri|ortofrutt|\bdok\b|\bdeco\b|in'?s mercato/i],
  ["ristoranti", /mpr srl|\bd303\b|corciulo|\bbim\b|\btonga\b|food concept|\btps\b|falco srl|qodeup|mezzadria|doppio senso|dispensa emilia|buffet|food kiosk|arancin|patate|martinucci|neretum|\bads\b|maglione|breasy|\bapp br\b|parthenope|ai banchi|\bcaf[eéè]\b|ristorant|pizzeri|trattoria|osteria|\bbar\b|caff[eè]|pasticceri|gelateri|sushi|kebab|burger|mc ?donald|\bkfc\b|starbucks|autogrill|deliveroo|glovo|just ?eat|uber ?eats|\bpoke\b|bistrot|\bpub\b|birreri|tavola calda|rosticceri|piadineri/i],
  ["trasporti", /\bpv ?\d{3,}|metano|petroli|impianto ss|unipoltech|unipolmove|\beni\b|new gas|gas network|enilive|\bq8|tamoil|\besso\b|\bshell\b|repsol|carburant|benzin|distributor|autostrad|telepass|parchegg|easypark|trenitalia|\bitalo\b|\batac\b|\bgtt\b|\buber\b|free ?now|\bbolt\b|\btaxi\b|ryanair|easyjet|wizz|ita airways|flixbus|\blime\b|assicurazion|\brca\b|officina|meccanic|gommist|revisione/i],
  ["salute", /crivide|tigot|acqua ?& ?sapone|\bdm\b drogerie|profumeri|buoni ?& ?belli|salone|farmaci|parafarm|medic|ospedal|clinic|dentist|ottic|analisi|\basl\b|ticket sanit|poliambulat|fisioterap|veterinar|barbier|parrucch|\bhair\b|estetist/i],
  ["shopping", /risparmio casa|aw ?lab|terranova|\bobi\b|lefties|kasanova|amazon|amzn|zalando|shein|\btemu\b|aliexpress|\bebay\b|\bikea\b|decathlon|mediaworld|unieuro|euronics|\bzara\b|h ?& ?m\b|primark|\bovs\b|uniqlo|\bnike\b|adidas|foot ?locker|sephora|douglas|mondadori|feltrinelli|apple store|leroy merlin|brico|vinted|paypal/i],
];

const HOME_TRANSFER = /affitto|locazion|\butenz|bollett|condomin/i;

/** Correzioni fatte a mano: chiave della controparte (partyKey) → categoria. */
export type CatRules = Record<string, CategoryKey>;

/**
 * Regola su un nome o una descrizione: `Bim*` (con * e ? come jolly, senza maiuscole) o `/regex/`.
 * `field`: "controparte" confronta il nome pulito (tutto, dall'inizio alla fine); "descrizione" cerca
 * dentro controparte grezza e causale. Con `since` vale solo dai movimenti di quel giorno in poi.
 */
export type PatternRule = { id: string; pattern: string; field: "controparte" | "descrizione"; category: CategoryKey; since: string | null; createdAt: string };

/** `installments`: rate dei debiti, riconosciute dall'importo; `rules`: correzioni a mano, che vincono su tutto; `patterns`: regole con i jolly; `closed`: spese fisse chiuse a mano (chiave → giorno). */
export type CatOpts = { installments?: number[]; rules?: CatRules; patterns?: PatternRule[]; closed?: Record<string, string> };

export const isCategory = (v: unknown): v is CategoryKey => typeof v === "string" && v in CATEGORIES;

const compiled = new Map<string, RegExp | null>();

/** Il pattern come espressione regolare; null se non è valido. */
export function compilePattern(pattern: string, field: PatternRule["field"] = "controparte"): RegExp | null {
  const id = `${field}:${pattern}`;
  if (compiled.has(id)) return compiled.get(id)!;
  let re: RegExp | null = null;
  const p = pattern.trim();
  try {
    if (p.length > 2 && p.startsWith("/") && p.lastIndexOf("/") > 0) {
      const end = p.lastIndexOf("/");
      re = new RegExp(p.slice(1, end), "i");
    } else if (p) {
      const body = p.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".");
      re = new RegExp(field === "controparte" ? `^${body}$` : body, "i");
    }
  } catch {
    re = null;
  }
  compiled.set(id, re);
  return re;
}

/** Il movimento rientra nella regola? */
export function patternMatches(rule: Pick<PatternRule, "pattern" | "field" | "since">, m: Pick<Movement, "party"> & { date?: string; info?: Movement["info"] }): boolean {
  if (rule.since && m.date && m.date < rule.since) return false;
  const re = compilePattern(rule.pattern, rule.field);
  if (!re) return false;
  if (rule.field === "controparte") return re.test(displayParty(m.party)) || re.test(m.party);
  return re.test(m.party) || (!!m.info?.text && re.test(m.info.text));
}

/** Categoria di un'uscita. */
export function categorize(m: Pick<Movement, "party" | "amount" | "currency"> & { date?: string; info?: Movement["info"]; category?: string; home?: true }, opts: CatOpts = {}): CategoryKey {
  // La categoria della sua etichetta: riguarda proprio questo movimento, vale più delle regole per negozio
  if (m.category && m.category in CATEGORIES) return m.category as CategoryKey;
  const rule = opts.rules?.[partyKey(m.party)];
  if (rule && rule in CATEGORIES) return rule;
  // Un bonifico istantaneo non ha controparte: la regola vale per chi lo riceve, comunque sia scritto il nome
  const payee = opts.rules ? payeeOf(m) : null;
  const byPayee = payee ? Object.entries(opts.rules!).find(([k]) => sameKey(k, partyKey(payee)))?.[1] : undefined;
  if (byPayee && byPayee in CATEGORIES) return byPayee;
  for (const p of opts.patterns ?? []) if (p.category in CATEGORIES && patternMatches(p, m)) return p.category;
  if (opts.installments?.some((i) => isInstallment(m as Movement, i))) return "rate";
  for (const [key, re] of RULES) if (re.test(m.party)) return key;
  // Un bonifico a una persona: lo dice la causale
  if (HOME_TRANSFER.test(m.info?.text ?? "") && payeeOf(m)) return "casa";
  if (m.home) return "casa";
  return "altro";
}

/**
 * Chi incassa l'affitto: se in almeno un bonifico la causale lo dice, valgono anche gli altri allo stesso nome, dove
 * la banca scrive solo il mese o niente. Così non serve nessun nome nelle regole.
 */
export function learnHome(moves: Movement[]): Movement[] {
  const payees = [...new Set(moves.flatMap((m) => (m.amount < 0 && HOME_TRANSFER.test(`${m.party} ${m.info?.text ?? ""}`) ? [payeeOf(m)] : [])).filter((p) => p !== null))].map((p) => partyKey(p)).filter(Boolean);
  if (!payees.length) return moves;
  return moves.map((m) => {
    const p = m.amount < 0 ? payeeOf(m) : null;
    return p && payees.some((k) => sameKey(k, partyKey(p))) ? { ...m, home: true as const } : m;
  });
}

/** Categoria che darebbero le sole regole automatiche, per mostrare cosa cambia una correzione. */
export const autoCategory = (m: Pick<Movement, "party" | "amount" | "currency">, opts: CatOpts = {}) => categorize(m, { ...opts, rules: undefined, patterns: undefined });

/** `total` è quello che hai speso tu (quota netta), `gross` quanto è uscito dal conto, `oneOff` la parte una tantum. */
export type CategoryTotal = { key: CategoryKey; label: string; color: number; total: number; gross: number; oneOff: number; moves: Movement[] };

/** Uscite (solo EUR, senza giroconti né soldi messi da parte) per categoria tra `since` e `until` inclusi, dalla più grande. */
export function spendingByCategory(moves: Movement[], since: string, until: string, cat: CatOpts = {}): CategoryTotal[] {
  const map = new Map<CategoryKey, CategoryTotal>();
  for (const m of moves) {
    if (m.kind !== "out" || m.currency !== "EUR" || m.date < since || m.date > until) continue;
    const key = categorize(m, cat);
    const cur = map.get(key) ?? { key, ...CATEGORIES[key], total: 0, gross: 0, oneOff: 0, moves: [] };
    cur.total -= m.amount;
    cur.gross -= m.gross ?? m.amount;
    if (m.oneOff) cur.oneOff -= m.amount;
    cur.moves.push(m);
    map.set(key, cur);
  }
  // "Altro" sempre in fondo: non è una categoria da confrontare con le altre
  return [...map.values()].sort((a, b) => (a.key === "altro" ? 1 : b.key === "altro" ? -1 : b.total - a.total));
}

/** Opzioni di categorizzazione dai dati della panoramica: rate dei debiti, correzioni a mano e regole con i jolly. */
export function catOptsOf(o: { debts: { installment?: number | null }[]; catRules?: CatRules; catPatterns?: PatternRule[]; closed?: Record<string, string> }): CatOpts {
  return { installments: o.debts.flatMap((d) => (d.installment ? [d.installment] : [])), rules: o.catRules ?? {}, patterns: o.catPatterns ?? [], closed: o.closed };
}
