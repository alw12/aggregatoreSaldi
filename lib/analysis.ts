/**
 * I movimenti come li vedono budget, medie e report: le spese divise valgono solo la tua quota (il lordo
 * resta in `gross`), le entrate che restituiscono quelle quote non sono entrate vere, e le spese con
 * un'etichetta una tantum sono segnate (`oneOff`) per restare fuori da medie, spesa abituale e avvisi.
 * Logica pura (testata in analysis.test.ts); i dati arrivano da analysis-store.ts.
 */

import type { Movement } from "./flows";
import type { CreditStatus } from "./credits";

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Etichetta una tantum predefinita: c'è sempre, anche se non l'hai segnata. */
export const ONE_OFF_TAG = "Una tantum";

export const isOneOffTag = (tag: string, oneOff: string[]) => [ONE_OFF_TAG, ...oneOff].some((t) => t.toLocaleLowerCase("it") === tag.trim().toLocaleLowerCase("it"));

export function adjustMoves(moves: Movement[], statuses: CreditStatus[], tagged: Map<string, string[]> = new Map(), oneOffTags: string[] = []): Movement[] {
  // Quote degli altri per spesa (crediti nati da quel movimento)
  const shares = new Map<string, number>();
  for (const s of statuses) if (s.credit.moveId) shares.set(s.credit.moveId, (shares.get(s.credit.moveId) ?? 0) + s.credit.amount);
  // Entrate che restituiscono quote già tolte dalle spese
  const back = new Map<string, number>();
  for (const s of statuses) {
    if (!s.credit.moveId) continue;
    s.repaid.forEach((m, i) => back.set(m.id, (back.get(m.id) ?? 0) + (s.repaidParts[i] ?? 0)));
  }
  const out: Movement[] = [];
  for (const m of moves) {
    let x: Movement = m;
    const share = shares.get(m.id);
    if (share && m.amount < 0) x = { ...x, amount: r2(Math.min(0, m.amount + share)), gross: m.amount };
    const ret = back.get(m.id);
    if (ret && m.amount > 0) {
      const rest = r2(m.amount - ret);
      if (rest <= 0.005) continue; // tutta restituzione: non è un'entrata
      x = { ...x, amount: rest, gross: m.amount };
    }
    if (m.amount < 0 && (tagged.get(m.id) ?? []).some((t) => isOneOffTag(t, oneOffTags))) x = { ...x, oneOff: true };
    out.push(x);
  }
  return out;
}

/** Le spese "abituali": senza quelle una tantum. Per medie, spesa abituale e avvisi del budget. */
export const usual = (moves: Movement[]) => moves.filter((m) => !m.oneOff);
