/**
 * Il "mese" dei conti: di norma dal 1° all'ultimo giorno, oppure da un giorno scelto (es. il 27, quando arriva
 * lo stipendio) al giorno prima dello stesso giorno del mese dopo. Logica pura (testata in period.test.ts).
 *
 * Ogni periodo ha come chiave il mese (YYYY-MM) in cui finisce: dal 27 novembre al 26 dicembre è "2026-12",
 * dicembre. Con il giorno 1 la chiave è il mese di calendario, come prima.
 */

import { businessDay } from "./bank-days";

export type PeriodCfg = {
  start: number; // giorno del mese in cui comincia il periodo (1-28)
  weekend: boolean; // se quel giorno le banche sono chiuse (fine settimana o festa) il periodo parte dal giorno lavorativo prima
  /** Inizi veri, dallo stipendio arrivato (pay-period.ts): chiave del periodo → primo giorno. Gli altri li dà il calendario. */
  starts?: Record<string, string>;
};

export const CALENDAR: PeriodCfg = { start: 1, weekend: false };
export const MAX_START = 28;

/** Impostazione salvata (nel budget) → configurazione valida. */
export function periodCfg(b?: { startDay?: number | null; startWeekend?: boolean | null } | null): PeriodCfg {
  const s = Math.floor(Number(b?.startDay));
  return s >= 2 && s <= MAX_START ? { start: s, weekend: !!b?.startWeekend } : CALENDAR;
}

const pad = (n: number) => String(n).padStart(2, "0");
export const daysInMonth = (ym: string) => new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0)).getUTCDate();
export function addMonths(ym: string, n: number): string {
  const d = new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}
const shift = (iso: string, days: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

const isCalendar = (p: PeriodCfg) => p.start <= 1;

/** Il giorno scelto del mese in cui comincia il periodo `key`, com'è sul calendario. */
export const plannedDay = (key: string, p: PeriodCfg) => `${addMonths(key, -1)}-${pad(p.start)}`;

/** Primo giorno del periodo `key`: quello dello stipendio, se è già arrivato; altrimenti quello previsto. */
export function periodStart(key: string, p: PeriodCfg = CALENDAR): string {
  if (isCalendar(p)) return `${key}-01`;
  if (p.starts?.[key]) return p.starts[key];
  const d = plannedDay(key, p);
  return p.weekend ? businessDay(d, -1) : d;
}

/** Ultimo giorno del periodo `key`: il giorno prima dell'inizio del periodo dopo. */
export function periodEnd(key: string, p: PeriodCfg = CALENDAR): string {
  return isCalendar(p) ? `${key}-${pad(daysInMonth(key))}` : shift(periodStart(addMonths(key, 1), p), -1);
}

/** Chiave del periodo che contiene il giorno `date`. */
export function periodOf(date: string, p: PeriodCfg = CALENDAR): string {
  const ym = date.slice(0, 7);
  if (isCalendar(p)) return ym;
  // L'inizio può scivolare nel mese prima (il 2 gennaio diventa il 31 dicembre) o in quello dopo (stipendio in ritardo)
  for (let n = 2; n > -1; n--) if (date >= periodStart(addMonths(ym, n), p)) return addMonths(ym, n);
  return addMonths(ym, -1);
}

/** Che giorno del periodo è `date` (il primo giorno è 1). */
export function periodDay(date: string, p: PeriodCfg = CALENDAR): number {
  return isCalendar(p) ? Number(date.slice(8, 10)) : daysBetween(periodStart(periodOf(date, p), p), date) + 1;
}

/** Quanti giorni dura il periodo. */
export function periodDays(key: string, p: PeriodCfg = CALENDAR): number {
  return daysBetween(periodStart(key, p), periodEnd(key, p)) + 1;
}

/** Nome del periodo: il mese in cui finisce ("dicembre"). */
export const periodName = (key: string) => new Date(`${key}-01T00:00:00Z`).toLocaleDateString("it-IT", { month: "long", timeZone: "UTC" });

const dayMonth = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("it-IT", { day: "numeric", month: "short", timeZone: "UTC" });

/** Date del periodo, solo se non è il mese di calendario: "27 nov – 26 dic"; altrimenti null. */
export function periodRange(key: string, p: PeriodCfg = CALENDAR): string | null {
  return isCalendar(p) ? null : `${dayMonth(periodStart(key, p))} – ${dayMonth(periodEnd(key, p))}`;
}

/** Nome con le date quando servono: "dicembre (27 nov – 26 dic)". */
export function periodLabel(key: string, p: PeriodCfg = CALENDAR): string {
  const r = periodRange(key, p);
  return r ? `${periodName(key)} (${r})` : periodName(key);
}
