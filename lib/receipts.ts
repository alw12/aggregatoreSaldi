/** Scontrini e garanzie attaccati a una spesa. Logica pura (testata in receipts.test.ts). */
import type { Movement } from "./flows";
import type { Deadline } from "./deadlines";
import { addMonthsKeepDay } from "./deadlines";
import { displayParty } from "./party";
import { fingerprint } from "./spend-notify";

export type Receipt = {
  id: string;
  moveId: string;
  fp: string; // per ritrovare la spesa se la banca le cambia id
  date: string;
  amount: number; // positivo
  shop: string;
  what: string | null;
  photo: boolean;
  warrantyUntil: string | null;
  returnUntil: string | null;
  updatedAt: string;
};

/** Garanzia legale per chi compra come privato: due anni dalla consegna. */
export const LEGAL_WARRANTY_MONTHS = 24;

const plusDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

export function newReceipt(id: string, m: Movement, f: { what: string | null; photo: boolean; warrantyMonths: number | null; returnDays: number | null }, now: string): Receipt {
  return {
    id,
    moveId: m.id,
    fp: fingerprint(m),
    date: m.date,
    amount: Math.abs(m.amount),
    shop: displayParty(m.party),
    what: f.what,
    photo: f.photo,
    warrantyUntil: f.warrantyMonths ? addMonthsKeepDay(m.date, f.warrantyMonths) : null,
    returnUntil: f.returnDays ? plusDays(m.date, f.returnDays) : null,
    updatedAt: now,
  };
}

/** id della spesa → scontrino; una spesa a cui la banca ha cambiato id si ritrova dall'impronta, entro 10 giorni. */
export function receiptsByMove(moves: Movement[], receipts: Receipt[]): Map<string, Receipt> {
  const out = new Map<string, Receipt>();
  const ids = new Set(moves.map((m) => m.id));
  for (const r of receipts) if (ids.has(r.moveId)) out.set(r.moveId, r);
  for (const r of receipts) {
    if (ids.has(r.moveId)) continue;
    const m = moves.find((x) => !out.has(x.id) && fingerprint(x) === r.fp && Math.abs(Date.parse(x.date) - Date.parse(r.date)) <= 10 * 86_400_000);
    if (m) out.set(m.id, r);
  }
  return out;
}

export const deadlineIds = (id: string) => [`sc-${id}-reso`, `sc-${id}-garanzia`];

/** I promemoria da mettere in Scadenze: da lì arrivano su Telegram e nel calendario. Niente per le date già passate. */
export function receiptDeadlines(r: Receipt, today: string): Deadline[] {
  const name = (r.what ?? r.shop).slice(0, 50);
  const [back, warranty] = deadlineIds(r.id);
  const base = { amount: null, repeat: "none" as const, note: `${r.shop}, ${new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" }).format(r.amount)}`, updatedAt: r.updatedAt };
  return [
    ...(r.returnUntil && r.returnUntil >= today ? [{ ...base, id: back, name: `Ultimo giorno per il reso: ${name}`, date: r.returnUntil, remindDays: 3 }] : []),
    ...(r.warrantyUntil && r.warrantyUntil >= today ? [{ ...base, id: warranty, name: `Scade la garanzia: ${name}`, date: r.warrantyUntil, remindDays: 30 }] : []),
  ];
}
