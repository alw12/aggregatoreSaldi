/** Previdenza: fondi pensione (con un valore) e stima della pensione pubblica (un'entrata futura). */

import { pensionInflow, type Payslip } from "./payslip";

export type PensionFund = {
  id: string;
  name: string;
  value: number; // valore della posizione alla data `asOf`, EUR
  contributed: number | null; // quanto è stato versato in tutto (tu, datore, TFR) alla data `asOf`, se lo sai
  /** Versamento di ogni mese (tuo + datore + TFR): dopo `asOf` si somma da solo, una volta al mese. */
  monthly?: number | null;
  /** YYYY-MM-DD: data a cui si riferiscono valore e versato, e giorno del mese dei versamenti. Assente nei fondi salvati prima. */
  asOf?: string | null;
  note: string | null;
  updatedAt: string;
};

/** Un fondo con i versamenti mensili arrivati dopo l'ultimo aggiornamento già sommati. */
export type PensionFundView = PensionFund & {
  current: number; // valore stimato oggi: valore + versamenti successivi
  paid: number | null; // versato stimato oggi
  payments: number; // versamenti mensili sommati da soli dopo `asOf`
  added: number; // il loro totale
  /** Data dell'ultimo versamento contato (o `asOf`): a questa data si riferiscono `current` e `paid`. */
  lastPayment: string;
  /** Versamenti dei cedolini usciti dopo `asOf`: trattenuti in busta, il fondo li mostra dopo qualche settimana. */
  pending: number;
  /** Quello che arriva in più in un anno con tredicesima e quattordicesima. */
  extraYear: number;
};

const slipDay = (p: Payslip) => p.payDate ?? `${p.month}-27`;

/** Versamenti di tredicesima e quattordicesima degli ultimi 12 mesi. */
export function yearlyExtra(slips: Payslip[], today: string): number {
  const from = shiftMonths(today, -12);
  return slips.filter((p) => p.extra && slipDay(p) > from && slipDay(p) <= today).reduce((s, p) => s + pensionInflow(p), 0);
}

/** La stessa data `n` mesi dopo; se il mese è più corto, il suo ultimo giorno (31 gen → 28 feb). */
export function shiftMonths(iso: string, n: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(d, last));
  return first.toISOString().slice(0, 10);
}

/** Quante volte è arrivato il giorno del versamento dopo `asOf`, fino a `today` incluso. */
export function paymentsSince(asOf: string, today: string): number {
  let n = 0;
  while (shiftMonths(asOf, n + 1) <= today) n++;
  return n;
}

/** `slips`: i cedolini, solo per il fondo a cui sono collegati. Dove ci sono, valgono loro al posto della stima mensile. */
export function fundView(f: PensionFund, today: string, slips: Payslip[] = []): PensionFundView {
  const asOf = f.asOf ?? f.updatedAt.slice(0, 10);
  const later = slips.filter((p) => slipDay(p) > asOf && slipDay(p) <= today);
  const pending = Math.round(later.reduce((s, p) => s + pensionInflow(p), 0) * 100) / 100;
  // I mesi dopo l'ultimo cedolino si stimano ancora
  const months = f.monthly ? paymentsSince(asOf, today) : 0;
  const payments = Math.max(0, months - later.filter((p) => !p.extra).length);
  const added = payments * (f.monthly ?? 0) + pending;
  return {
    ...f,
    current: f.value + added,
    paid: f.contributed === null ? null : f.contributed + added,
    payments,
    added,
    lastPayment: later.map(slipDay).reduce((a, d) => (d > a ? d : a), shiftMonths(asOf, months)),
    pending,
    extraYear: yearlyExtra(slips, today),
  };
}

/** Pensione pubblica stimata (es. simulazione INPS "La mia pensione futura"). */
export type PublicPension = {
  monthly: number; // assegno mensile stimato, EUR
  gross?: boolean; // l'importo è lordo; assente = lordo, come la stima INPS
  from: string; // YYYY-MM, decorrenza stimata
  early?: { monthly: number; from: string } | null; // pensione anticipata, se la stima la dà (stesso lordo/netto)
  note: string | null;
  updatedAt: string;
};

export type PensionSummary = {
  value: number;
  /** Versato e guadagno solo sui fondi di cui conosci il versato; null se nessuno. */
  contributed: number | null;
  gain: number | null;
};

export function summarizeFunds(funds: PensionFundView[]): PensionSummary {
  const value = funds.reduce((s, f) => s + f.current, 0);
  const known = funds.filter((f) => f.paid !== null);
  if (!known.length) return { value, contributed: null, gain: null };
  const contributed = known.reduce((s, f) => s + (f.paid ?? 0), 0);
  return { value, contributed, gain: known.reduce((s, f) => s + f.current, 0) - contributed };
}

/** Mesi che mancano alla decorrenza (0 se già passata), contando da `today` (YYYY-MM-DD). */
export function monthsUntil(from: string, today: string): number {
  const [fy, fm] = from.split("-").map(Number);
  const [ty, tm] = today.split("-").map(Number);
  return Math.max(0, (fy - ty) * 12 + (fm - tm));
}

/** "tra 31 anni e 4 mesi", "tra 5 mesi", "già iniziata". */
export function untilLabel(months: number): string {
  if (months <= 0) return "già iniziata";
  const y = Math.floor(months / 12);
  const m = months % 12;
  const parts = [y ? `${y} ${y === 1 ? "anno" : "anni"}` : "", m ? `${m} ${m === 1 ? "mese" : "mesi"}` : ""].filter(Boolean);
  return `tra ${parts.join(" e ")}`;
}
