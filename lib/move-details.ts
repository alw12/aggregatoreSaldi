import type { Movement } from "./flows";
import { displayParty } from "./party";

/**
 * Scheda di un movimento: data e ora, luogo, se il pagamento è online o di persona.
 * Le banche non hanno campi per l'ora o per il canale: si ricavano dalla causale (es. BancoPosta
 * "PAGAMENTO POS BAR X 28/11/2026 21.04 VINCI Op.123 carta ****1234"), dal codice esercente e
 * dall'indirizzo, quando ci sono. Quello che non si trova resta vuoto: niente supposizioni.
 */

export type Channel = "online" | "store" | "atm" | "card" | "transfer" | "debit" | "unknown";

export type MoveDetails = {
  merchant: string;
  date: string; // giorno dell'operazione, YYYY-MM-DD
  time: string | null; // HH:MM
  booked: string | null; // contabilizzato, se diverso dal giorno dell'operazione
  valueDate: string | null; // valuta, se diversa dalla contabilizzazione
  place: string | null;
  address: string | null;
  channel: Channel;
  channelLabel: string;
  why: string | null; // da cosa si capisce il canale
  card: string | null; // ultime 4 cifre
  mcc: string | null; // tipo di esercente, in parole
  original: string | null; // importo nella valuta dell'acquisto
  pending: boolean;
  text: string; // descrizione completa della banca
  code: string | null;
  note: string | null;
  mapQuery: string | null; // per cercare il posto sulla mappa
};

export const CHANNEL_LABEL: Record<Channel, string> = {
  online: "Online",
  store: "Di persona, in negozio",
  atm: "Prelievo di contanti",
  card: "Con carta (online o di persona: la banca non lo dice)",
  transfer: "Bonifico",
  debit: "Addebito diretto (domiciliazione)",
  unknown: "Non indicato dalla banca",
};

// Codici esercente (ISO 18245) più comuni; quelli di vendita a distanza dicono anche "online"
const MCC: Record<string, string> = {
  "4111": "trasporto locale",
  "4112": "treni",
  "4121": "taxi e NCC",
  "4131": "autobus",
  "4511": "compagnie aeree",
  "4784": "pedaggi",
  "4814": "telefonia",
  "4816": "servizi internet",
  "4899": "TV e streaming",
  "4900": "luce, gas e acqua",
  "5311": "grandi magazzini",
  "5331": "negozi di articoli vari",
  "5411": "supermercato",
  "5462": "panetteria",
  "5499": "alimentari",
  "5541": "distributore di carburante",
  "5542": "distributore self-service",
  "5651": "abbigliamento",
  "5661": "calzature",
  "5691": "abbigliamento",
  "5732": "elettronica",
  "5812": "ristorante",
  "5813": "bar e locali",
  "5814": "fast food",
  "5815": "contenuti digitali",
  "5816": "giochi digitali",
  "5817": "app e software",
  "5818": "contenuti digitali",
  "5912": "farmacia",
  "5941": "articoli sportivi",
  "5942": "libreria",
  "5964": "vendita per catalogo",
  "5965": "vendita per corrispondenza",
  "5966": "vendita telefonica",
  "5967": "vendita a distanza",
  "5968": "abbonamenti online",
  "5969": "vendita a distanza",
  "5977": "profumeria e cosmetici",
  "5999": "negozio",
  "6011": "sportello bancomat",
  "7011": "hotel",
  "7230": "parrucchiere ed estetica",
  "7523": "parcheggi",
  "7832": "cinema",
  "8011": "medico",
  "8021": "dentista",
  "8099": "servizi sanitari",
};
const ONLINE_MCC = new Set(["4816", "5815", "5816", "5817", "5818", "5964", "5965", "5966", "5967", "5968", "5969"]);

const ONLINE =
  /\bwww\.|https?:|\b[a-z0-9-]+\.(com|it|net|eu|de|fr|es|nl|io|co\.uk)\b|e-?commerce|\bon-?line\b|internet|paypal|amazon|apple\.com|google\s*\*|netflix|spotify|ebay|zalando|aliexpress|\btemu\b|shein|vinted|booking\.com|airbnb|deliveroo|glovo|just ?eat|\buber\b/i;
const ATM = /\bprelievo\b|\bprel\.|\batm\b|cash withdrawal|\bcash at\b|bancomat\s+prel/i;
const DEBIT = /addebito diretto|domiciliazione|\bsdd\b|\bcid\.|\bmandato\b|direct debit/i;
const TRANSFER = /\bbonifico\b|postagiro|giroconto|\bsct\b|\btrn\b|transfer to|transfer from|\bsepa credit/i;
const STORE = /pagamento pos|\bpos\b|contactless|c-less|apple pay|google pay|samsung pay/i;
const CARD = /\bcarta\b|\bcard\b|\bvisa\b|mastercard|maestro/i;

/** Ultime 4 cifre della carta scritte nella causale ("carta ****1234", "XXXX XXXX XXXX 1234"), se ci sono. */
export function cardOf(text: string): string | null {
  return text.match(/(?:\*{2,}|\bx{4,})\s?(\d{4})\b/i)?.[1] ?? null;
}

const pad = (n: number) => String(n).padStart(2, "0");

function validTime(h: number, m: number): string | null {
  return h < 24 && m < 60 ? `${pad(h)}:${pad(m)}` : null;
}

/** Giorno e ora scritti nella causale ("28/11/2026 21.04", "del 28.11.26 ore 21:04", ISO). */
export function whenFromText(text: string): { date: string | null; time: string | null } {
  const iso = text.match(/\b(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/);
  if (iso) return { date: `${iso[1]}-${iso[2]}-${iso[3]}`, time: validTime(+iso[4], +iso[5]) };
  const d = text.match(/\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})\b(?:\s+(?:ore\s+|alle\s+|h\s*)?(\d{1,2})[.:](\d{2})\b)?/i);
  let date: string | null = null;
  let time: string | null = null;
  if (d) {
    const year = d[3].length === 2 ? `20${d[3]}` : d[3];
    if (+d[2] >= 1 && +d[2] <= 12 && +d[1] >= 1 && +d[1] <= 31) date = `${year}-${pad(+d[2])}-${pad(+d[1])}`;
    if (d[4]) time = validTime(+d[4], +d[5]);
  }
  if (!time) {
    const t = text.match(/\b(?:ore|alle|h)\s*(\d{1,2})[.:](\d{2})\b/i);
    if (t) time = validTime(+t[1], +t[2]);
  }
  return { date, time };
}

const titleCase = (s: string) =>
  s === s.toUpperCase() ? s.toLowerCase().replace(/(^|[\s'(-])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase()) : s;

/** Località dopo data e ora, come nelle causali POS italiane: "… 21/11/2026 10.49 CALENZANO Op.683101 carta …". */
export function placeFromText(text: string): string | null {
  const m = text.match(/\d{1,2}[/.]\d{1,2}[/.]\d{2,4}\s+(?:ore\s+)?\d{1,2}[.:]\d{2}\s+(.+?)(?=\s+(?:op\.|carta\b|card\b|\*{2,})|$)/i);
  const place = m?.[1].replace(/\s+/g, " ").trim();
  if (!place || /^(op\.|carta|card)\b/i.test(place) || !/\p{L}{2}/u.test(place)) return null;
  return titleCase(place.slice(0, 60));
}

export function channelOf(text: string, mcc?: string): { channel: Channel; why: string | null } {
  const hit = (re: RegExp) => text.match(re)?.[0];
  let w: string | undefined;
  if ((w = hit(ATM)) || mcc === "6011") return { channel: "atm", why: w ? `la banca scrive «${w.trim()}»` : "codice esercente 6011 (sportello)" };
  if ((w = hit(DEBIT))) return { channel: "debit", why: `la banca scrive «${w.trim()}»` };
  if ((w = hit(TRANSFER)) && !hit(STORE)) return { channel: "transfer", why: `la banca scrive «${w.trim()}»` };
  if (mcc && ONLINE_MCC.has(mcc)) return { channel: "online", why: `codice esercente ${mcc} (${MCC[mcc]})` };
  if ((w = hit(ONLINE))) return { channel: "online", why: `la descrizione contiene «${w.trim()}»` };
  if ((w = hit(STORE))) return { channel: "store", why: `la banca scrive «${w.trim()}»` };
  if (mcc || hit(CARD)) return { channel: "card", why: mcc ? `codice esercente ${mcc}` : null };
  return { channel: "unknown", why: null };
}

const money = (n: number, currency: string) => {
  try {
    return new Intl.NumberFormat("it-IT", { style: "currency", currency, useGrouping: "always" }).format(n);
  } catch {
    return `${n.toFixed(2)} ${currency}`;
  }
};

const COUNTRY = new Intl.DisplayNames(["it"], { type: "region" });

export function moveDetails(m: Movement): MoveDetails {
  const info = m.info ?? {};
  // La causale completa; senza (movimenti letti prima di questa versione) basta la descrizione salvata
  const text = [info.text, m.party].filter(Boolean).join(" · ");
  const fromText = whenFromText(text);
  const date = fromText.date ?? info.opDate ?? m.date;
  const booked = info.booked ?? m.date;
  const { channel, why } = channelOf(`${text} ${info.code ?? ""}`, info.mcc);
  const town = info.town ? titleCase(info.town) : placeFromText(text);
  const country = info.country && info.country !== "IT" ? COUNTRY.of(info.country) ?? info.country : null;
  const place = [town, country].filter(Boolean).join(", ") || null;
  const merchant = displayParty(m.party);
  const physical = channel === "store" || channel === "atm" || channel === "card" || channel === "unknown";
  return {
    merchant,
    date,
    time: fromText.time,
    booked: booked !== date ? booked : null,
    valueDate: info.valueDate && info.valueDate !== booked ? info.valueDate : null,
    place,
    address: info.address ?? null,
    channel,
    channelLabel: CHANNEL_LABEL[channel],
    why,
    card: cardOf(text),
    mcc: info.mcc ? (MCC[info.mcc] ? `${MCC[info.mcc]} (${info.mcc})` : info.mcc) : null,
    original: info.original
      ? `${money(info.original.amount, info.original.currency)}${info.original.rate ? ` (cambio ${info.original.rate})` : ""}`
      : null,
    pending: !!info.pending,
    text: info.text ?? m.party,
    code: info.code ?? null,
    note: info.note ?? null,
    // Solo per i pagamenti di persona e se c'è qualcosa da cercare oltre al nome
    mapQuery: m.amount < 0 && physical && (place || info.address) ? [merchant, info.address, place].filter(Boolean).join(", ") : null,
  };
}
