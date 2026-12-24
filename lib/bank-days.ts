/** Giorni lavorativi delle banche e conti sulle date: senza altri moduli dietro, così lo usano tutti. */

const DAY = 86_400_000;
const toTime = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
const toIso = (t: number) => new Date(t).toISOString().slice(0, 10);
export const daysBetween = (from: string, to: string) => Math.round((toTime(to) - toTime(from)) / DAY);
export const shift = (iso: string, n: number) => toIso(toTime(iso) + n * DAY);

/** Domenica di Pasqua (algoritmo di Gauss, calendario gregoriano). */
function easter(year: number): string {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

const FIXED = new Set(["01-01", "01-06", "04-25", "05-01", "06-02", "08-15", "11-01", "12-08", "12-25", "12-26"]);

/** Sabato, domenica o festa nazionale (con il lunedì dell'Angelo): le banche non lavorano. */
export function isBankHoliday(iso: string): boolean {
  const wd = new Date(toTime(iso)).getUTCDay();
  if (wd === 0 || wd === 6) return true;
  if (FIXED.has(iso.slice(5))) return true;
  return iso === shift(easter(Number(iso.slice(0, 4))), 1);
}

/** Il primo giorno lavorativo andando indietro (-1) o avanti (+1), compreso `iso`. */
export function businessDay(iso: string, dir: -1 | 1): string {
  let d = iso;
  for (let n = 0; n < 10 && isBankHoliday(d); n++) d = shift(d, dir);
  return d;
}

/** Il giorno `day` del mese `ym` (YYYY-MM), o l'ultimo se il mese è più corto. */
export function dayOf(ym: string, day: number): string {
  const [y, m] = ym.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${ym}-${String(Math.min(day, last)).padStart(2, "0")}`;
}

export const addMonth = (ym: string, n: number) => {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
};
