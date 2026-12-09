import "server-only";
import { redis } from "./store";
import type { Payslip } from "./payslip";

export type { Payslip } from "./payslip";

/** Impostazioni dello stipendio: il fondo pensione a cui va il versamento letto dai cedolini. */
export type PayslipSettings = { pensionFundId: string | null };

/** Il PDF di un cedolino salvato per rivederlo: quando è arrivato e quanto pesa. */
export type PayslipPdfMeta = { size: number; uploadedAt: string };

const KEY = "saldi:payslips";
const SETTINGS_KEY = "saldi:payslip-settings";
/** Mese → PayslipPdfMeta, per sapere quali PDF ci sono senza leggerli. */
const PDF_INDEX_KEY = "saldi:payslip-pdfs";
const pdfKey = (month: string) => `saldi:payslip-pdf:${month}`;

/** Cedolini dal più vecchio: i numeri letti. Il PDF, se c'è, sta a parte (getPayslipPdf). */
export async function listPayslips(): Promise<Payslip[]> {
  const r = redis();
  if (!r) return [];
  const data = await r.hgetall<Record<string, Payslip>>(KEY);
  return Object.values(data ?? {}).sort((a, b) => a.month.localeCompare(b.month));
}

export async function savePayslip(p: Payslip): Promise<void> {
  const r = redis();
  if (!r) throw new Error("Storage non configurato");
  await r.hset(KEY, { [p.month]: p });
}

export async function removePayslip(month: string): Promise<void> {
  const r = redis();
  if (!r) return;
  await Promise.all([r.hdel(KEY, month), r.hdel(PDF_INDEX_KEY, month), r.del(pdfKey(month))]);
}

/** I PDF salvati, per mese. I cedolini caricati prima che Saldi li conservasse non ci sono. */
export async function listPayslipPdfs(): Promise<Record<string, PayslipPdfMeta>> {
  const r = redis();
  if (!r) return {};
  return (await r.hgetall<Record<string, PayslipPdfMeta>>(PDF_INDEX_KEY)) ?? {};
}

/** Salva il PDF del mese (in base64, accanto ai numeri). Un nuovo caricamento dello stesso mese lo sostituisce. */
export async function savePayslipPdf(month: string, pdf: Uint8Array): Promise<void> {
  const r = redis();
  if (!r) throw new Error("Storage non configurato");
  const meta: PayslipPdfMeta = { size: pdf.byteLength, uploadedAt: new Date().toISOString() };
  await r.set(pdfKey(month), Buffer.from(pdf).toString("base64"));
  await r.hset(PDF_INDEX_KEY, { [month]: meta });
}

export async function getPayslipPdf(month: string): Promise<Uint8Array | null> {
  const r = redis();
  if (!r) return null;
  const b64 = await r.get<string>(pdfKey(month));
  if (typeof b64 !== "string" || !b64) return null;
  return new Uint8Array(Buffer.from(b64, "base64"));
}

export async function getPayslipSettings(): Promise<PayslipSettings> {
  const r = redis();
  if (!r) return { pensionFundId: null };
  return (await r.get<PayslipSettings>(SETTINGS_KEY)) ?? { pensionFundId: null };
}

export async function savePayslipSettings(s: PayslipSettings): Promise<void> {
  const r = redis();
  if (!r) throw new Error("Storage non configurato");
  await r.set(SETTINGS_KEY, s);
}
