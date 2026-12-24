/** Nomi delle controparti: versione leggibile e chiave stabile tra un movimento e l'altro (testate in party.test.ts). */

/**
 * Nome leggibile dalla descrizione della banca: via "PAGAMENTO POS", data e ora, numero di operazione,
 * carta, codici del mandato SEPA. Le descrizioni tutte maiuscole diventano Maiuscole Iniziali.
 */
export function displayParty(party: string): string {
  let s = party
    .replace(/^(pagamento pos|domiciliazione \(addebito diretto sepa\)|addebito diretto sepa|postagiro a|bonifico a favore di|bonifico a)\s+/i, "")
    .replace(/\s+(\d{2}\/\d{2}\/\d{2,4}|cid\.|op\.|carta\b|man\.|trn\b|mndt).*$/i, "")
    .replace(/^www\./i, "")
    .trim();
  if (s && s === s.toUpperCase()) s = s.toLowerCase().replace(/(^|[\s(])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase());
  return s || party;
}

// Parole di servizio delle banche che non distinguono chi incassa
const NOISE = new Set(["pagamento", "pag", "pos", "addebito", "addebiti", "diretto", "sdd", "sepa", "carta", "bonifico", "favore", "disposizione", "vs", "presso", "ricorrente", "del", "di", "a", "op", "www", "srl", "spa", "s", "r", "l", "p"]);

/**
 * Chiave della controparte: minuscole, senza codici (le parole con cifre: numero d'ordine, punto vendita,
 * data) e senza parole di servizio. "Amazon* B83ak5op4" e "Amazon* Nk1oh9mi4" → "amazon";
 * "Mc Donald S 14" → "mc donald".
 */
export function partyKey(party: string): string {
  return displayParty(party)
    .toLowerCase()
    .split(/[^\p{L}\p{N}&]+/u)
    .filter((w) => w && !/\d/.test(w) && !NOISE.has(w))
    .join(" ")
    .slice(0, 40);
}

type Payable = { party: string; info?: { text?: string } };
const TRANSFER_OUT = /\b(bonifico|postagiro)\b/i;
const BANK_FEE = /^\s*(commissioni?|spese)\b/i;

/**
 * Chi riceve un bonifico, letto dalla causale: quelli istantanei arrivano senza controparte ("BONIFICO SEPA
 * ISTANTANEO TRN … A nome PER …"). Null se non è un bonifico o il nome non c'è.
 */
export function payeeOf(m: Payable): string | null {
  if (BANK_FEE.test(m.party)) return null;
  for (const t of [m.info?.text, m.party]) {
    if (!t || BANK_FEE.test(t) || !TRANSFER_OUT.test(t)) continue;
    const after = t.slice(t.search(TRANSFER_OUT));
    const hit = /\b(?:benef(?:iciario)?\b\.?|a favore di|a)\s*:?\s+(\p{L}[\p{L}'.\- ]*?)(?=\s+(?:per|trn|cro|iban|causale)\b|\s+pe?\s*$|\s*\d|\s*$)/iu.exec(after);
    if (hit && hit[1].length >= 3) return hit[1].trim();
  }
  return null;
}

const compact = (key: string) => key.replace(/[^\p{L}\p{N}&]/gu, "");

/** Chiave di chi riceve i soldi: per i bonifici senza spazi ("de rossi" e "derossi" sono la stessa persona). */
export function payeeKey(m: Payable): string {
  const p = payeeOf(m);
  return p ? compact(partyKey(p)) : partyKey(m.party);
}

/** Lo stesso nome scritto in due modi? Confronta due chiavi senza guardare gli spazi. */
export const sameKey = (a: string, b: string) => compact(a) === compact(b);

/** Nome da mostrare per chi riceve un bonifico, con le iniziali maiuscole. */
export const payeeName = (m: Payable) => {
  const p = payeeOf(m);
  return p ? p.toLowerCase().replace(/(^|[\s'-])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase()) : m.party;
};
