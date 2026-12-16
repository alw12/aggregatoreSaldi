/**
 * Giorni senza spese: quanti giorni di fila non hai speso niente, a parte le spese fisse (abbonamenti,
 * affitto, rate) che partono da sole. Logica pura (testata in no-spend.test.ts).
 */

import type { Movement } from "./flows";
import { categorize, type CatOpts } from "./categories";
import { recurringSpending } from "./budget";
import { partyKey } from "./party";
import { spendDay } from "./trip";

export type NoSpendDay = { date: string; free: boolean };
export type NoSpend = {
  streak: number; // giorni di fila senza spese, oggi compreso se oggi non hai speso
  todayFree: boolean;
  monthRecord: number; // la serie più lunga del mese in corso
  monthFree: number; // giorni senza spese nel mese
  month: NoSpendDay[]; // dal 1° (o dal primo giorno con dati) a oggi
};

const shiftDay = (iso: string, days: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

/** I giorni in cui hai speso: uscite in EUR che non sono spese fisse né rate. */
export function spendDays(moves: Movement[], today: string, cat: CatOpts = {}): Set<string> {
  const fixed = new Set(recurringSpending(moves, today, cat).map((r) => partyKey(r.party)));
  const out = new Set<string>();
  for (const m of moves) {
    if (m.kind !== "out" || m.currency !== "EUR" || m.amount >= 0) continue;
    if (fixed.has(partyKey(m.party)) || categorize(m, cat) === "rate") continue;
    out.add(spendDay(m));
  }
  return out;
}

export function noSpend(moves: Movement[], today: string, cat: CatOpts = {}): NoSpend {
  const spent = spendDays(moves, today, cat);
  const first = moves.reduce((a, m) => (m.date < a ? m.date : a), today);
  const free = (d: string) => d >= first && !spent.has(d);
  let streak = 0;
  for (let d = today; free(d) && streak < 400; d = shiftDay(d, -1)) streak++;
  const monthStart = `${today.slice(0, 7)}-01`;
  const month: NoSpendDay[] = [];
  for (let d = monthStart > first ? monthStart : first; d <= today; d = shiftDay(d, 1)) month.push({ date: d, free: free(d) });
  let run = 0;
  let monthRecord = 0;
  for (const d of month) {
    run = d.free ? run + 1 : 0;
    monthRecord = Math.max(monthRecord, run);
  }
  return { streak, todayFree: free(today), monthRecord, monthFree: month.filter((d) => d.free).length, month };
}

/** Il messaggio della sera, se oggi non hai speso e la serie è di almeno 2 giorni; altrimenti null. */
export function noSpendMessage(n: NoSpend): string | null {
  if (!n.todayFree || n.streak < 2) return null;
  const record = n.streak >= 3 && n.streak >= n.monthRecord ? " È il record del mese." : "";
  return [
    `<b>Oggi nessuna spesa: ${n.streak} giorni di fila</b>${record}`,
    `Questo mese ${n.monthFree} ${n.monthFree === 1 ? "giorno" : "giorni"} senza spese. Le spese fisse (abbonamenti, affitto, rate) non contano.`,
    "<i>Se hai pagato con la carta, la banca può mostrarlo domani: in quel caso la serie si corregge da sola.</i>",
  ].join("\n");
}
