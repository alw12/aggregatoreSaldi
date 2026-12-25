/**
 * Tredicesima e quattordicesima dentro i mesi dei conti: arrivano una volta l'anno, quindi non devono alzare
 * le entrate "di solito" con cui si stimano gli altri mesi. Molte banche le scrivono come uno stipendio
 * qualunque: si riconoscono perché nello stesso mese lo stesso datore di lavoro ha pagato anche lo stipendio.
 * Logica pura (testata in extra-pay.test.ts).
 */

import type { Movement } from "./flows";
import { partyKey } from "./party";
import { CALENDAR, periodOf, type PeriodCfg } from "./period";
import { isSalary } from "./salary";

export const EXTRA_PAY = /tredicesim|quattordicesim|13[ªa^]|14[ªa^]|gratifica/i;

const dayOf = (m: Movement) => Number(m.date.slice(8, 10));
/** Distanza tra due giorni del mese: tra il 30 e il 2 ce ne sono pochi, non 28. */
const dayGap = (a: number, b: number) => Math.min(Math.abs(a - b), 31 - Math.abs(a - b));

/** Giorni di distanza dal solito oltre i quali non è lo stipendio in anticipo per le feste. */
const FAR = 7;

/** Gli accrediti che sono una mensilità in più, non lo stipendio del mese. */
export function extraPays(moves: Movement[], p: PeriodCfg = CALENDAR): Movement[] {
  const out: Movement[] = [];
  const add = (m: Movement) => {
    out.push(m);
  };
  const byPayer = new Map<string, Movement[]>();
  for (const m of [...moves].sort((a, b) => a.date.localeCompare(b.date))) {
    if (m.kind !== "in" || m.info?.pending || !isSalary(m, moves)) continue;
    if (EXTRA_PAY.test(`${m.party} ${m.info?.text ?? ""}`)) {
      add(m);
      continue;
    }
    const payer = partyKey(m.party);
    byPayer.set(payer, [...(byPayer.get(payer) ?? []), m]);
  }
  for (const pays of byPayer.values()) {
    const periods = new Map<string, Movement[]>();
    for (const m of pays) {
      const key = periodOf(m.date, p);
      periods.set(key, [...(periods.get(key) ?? []), m]);
    }
    const several = [...periods.values()].filter((l) => l.length > 1);
    // Chi è pagato ogni due settimane ha più accrediti quasi sempre: lì nessuno è una mensilità in più
    if (several.length * 2 >= periods.size) continue;
    const days = pays.map(dayOf).sort((a, b) => a - b);
    const usual = days[Math.floor(days.length / 2)];
    for (const list of several) {
      const [, ...extra] = [...list].sort((a, b) => dayGap(dayOf(a), usual) - dayGap(dayOf(b), usual) || b.amount - a.amount);
      extra.forEach(add);
    }
    // Il mese in corso, con lo stipendio che deve ancora arrivare: un accredito lontano dal solito giorno è quella in più
    const last = [...periods.values()].at(-1)!;
    if (periods.size > 3 && last.length === 1 && dayGap(dayOf(last[0]), usual) > FAR) add(last[0]);
  }
  return out;
}

/** Quanto è arrivato di mensilità in più in ogni mese dei conti (solo i mesi in cui c'è). */
export function extraPayByPeriod(moves: Movement[], p: PeriodCfg = CALENDAR): Map<string, number> {
  const out = new Map<string, number>();
  for (const m of extraPays(moves, p)) {
    const key = periodOf(m.date, p);
    out.set(key, (out.get(key) ?? 0) + m.amount);
  }
  return out;
}
