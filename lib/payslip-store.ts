import "server-only";
import { redis } from "./store";
import { payslipId, sortSlips, type Payslip } from "./payslip";

export type { Payslip } from "./payslip";

/** Impostazioni dello stipendio: il fondo pensione a cui va il versamento letto dai cedolini. */
export type PayslipSettings = { pensionFundId: string | null };

/** Il PDF di un cedolino salvato per rivederlo: quando è arrivato e quanto pesa. */
export type PayslipPdfMeta = { size: number; uploadedAt: string };

const KEY = "saldi:payslips";
const SETTINGS_KEY = "saldi:payslip-settings";
/** Cedolino (payslipId) → PayslipPdfMeta, per sapere quali PDF ci sono senza leggerli. */
const PDF_INDEX_KEY = "saldi:payslip-pdfs";
const pdfKey = (id: string) => `saldi:payslip-pdf:${id}`;

/**
 * Cedolini dal più vecchio: i numeri letti. Il PDF, se c'è, sta a parte (getPayslipPdf).
 * Chiave: il mese, o il mese con "-13"/"-14" per tredicesima e quattordicesima (payslipId).
 */
export async function listPayslips(): Promise<Payslip[]> {
  const r = redis();
  if (!r) return [];
  const data = await r.hgetall<Record<string, Payslip>>(KEY);
  return sortSlips(Object.values(data ?? {}));
}

export async function savePayslip(p: Payslip): Promise<void> {
  const r = redis();
  if (!r) throw new Error("Storage non configurato");
  await r.hset(KEY, { [payslipId(p)]: p });
}

export async function removePayslip(id: string): Promise<void> {
  const r = redis();
  if (!r) return;
  await Promise.all([r.hdel(KEY, id), r.hdel(PDF_INDEX_KEY, id), r.del(pdfKey(id))]);
}

/** I PDF salvati, per cedolino (payslipId). I cedolini caricati prima che Saldi li conservasse non ci sono. */
export async function listPayslipPdfs(): Promise<Record<string, PayslipPdfMeta>> {
  const r = redis();
  if (!r) return {};
  return (await r.hgetall<Record<string, PayslipPdfMeta>>(PDF_INDEX_KEY)) ?? {};
}

/** Salva il PDF del cedolino (in base64, accanto ai numeri). Un nuovo caricamento dello stesso cedolino lo sostituisce. */
export async function savePayslipPdf(id: string, pdf: Uint8Array): Promise<void> {
  const r = redis();
  if (!r) throw new Error("Storage non configurato");
  const meta: PayslipPdfMeta = { size: pdf.byteLength, uploadedAt: new Date().toISOString() };
  await r.set(pdfKey(id), Buffer.from(pdf).toString("base64"));
  await r.hset(PDF_INDEX_KEY, { [id]: meta });
}

export async function getPayslipPdf(id: string): Promise<Uint8Array | null> {
  const r = redis();
  if (!r) return null;
  const b64 = await r.get<string>(pdfKey(id));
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
