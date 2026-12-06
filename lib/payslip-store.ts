import "server-only";
import { redis } from "./store";
import type { Payslip } from "./payslip";

export type { Payslip } from "./payslip";

/** Impostazioni dello stipendio: il fondo pensione a cui va il versamento letto dai cedolini. */
export type PayslipSettings = { pensionFundId: string | null };

const KEY = "saldi:payslips";
const SETTINGS_KEY = "saldi:payslip-settings";

/** Cedolini dal più vecchio. Solo i numeri letti: il PDF non viene conservato. */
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
  await r.hdel(KEY, month);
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
