/**
 * I movimenti come li vedono budget, medie e report: le spese divise valgono solo la tua quota (il lordo
 * resta in `gross`), le entrate che restituiscono quelle quote non sono entrate vere, e le spese con
 * un'etichetta una tantum sono segnate (`oneOff`) per restare fuori da medie, spesa abituale e avvisi, e i
 * movimenti stornati (etichetta "Storno" e il rientro che li annulla) o con l'etichetta "Non contare" non
 * contano per niente.
 * Logica pura (testata in analysis.test.ts); i dati arrivano da analysis-store.ts.
 */

import type { Movement } from "./flows";
import type { CreditStatus } from "./credits";

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Etichetta una tantum predefinita: c'è sempre, anche se non l'hai segnata. */
export const ONE_OFF_TAG = "Una tantum";

export const isOneOffTag = (tag: string, oneOff: string[]) => [ONE_OFF_TAG, ...oneOff].some((t) => t.toLocaleLowerCase("it") === tag.trim().toLocaleLowerCase("it"));

/** Etichetta per i movimenti da non contare: un pagamento sbagliato e poi restituito, un addebito stornato. */
export const STORNO_TAG = "Storno";

export const isStornoTag = (tag: string) => tag.trim().toLocaleLowerCase("it") === STORNO_TAG.toLocaleLowerCase("it");

/**
 * Etichetta per un movimento da non contare da solo, senza cercare il movimento opposto: una spesa che ti
 * rimborsa l'azienda, un acquisto fatto per qualcuno che ti ha già dato i soldi in contanti.
 */
export const EXCLUDE_TAG = "Non contare";

export const isExcludeTag = (tag: string) => tag.trim().toLocaleLowerCase("it") === EXCLUDE_TAG.toLocaleLowerCase("it");

/** Come contare un movimento, dalle sue etichette: normale, una tantum (fuori dalle medie) o per niente. */
export function countMode(tags: string[], oneOff: string[] = []): "normale" | "una-tantum" | "non-contare" {
  if (tags.some((t) => isExcludeTag(t) || isStornoTag(t))) return "non-contare";
  if (tags.some((t) => isOneOffTag(t, oneOff))) return "una-tantum";
  return "normale";
}

/** Etichetta per dire che due addebiti uguali sono due acquisti veri, non un doppione. */
export const TWO_TAG = "Due acquisti";

const lower = (s: string) => s.trim().toLocaleLowerCase("it");

const dayDiff = (a: string, b: string) => Math.abs(Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000;

/** Entro quanti giorni il rientro (o l'addebito) che annulla un movimento stornato si abbina da solo. */
export const STORNO_DAYS = 30;

/**
 * Movimenti da non contare: id → id del movimento che lo annulla (null se non c'è). Sono quelli con
 * l'etichetta "Storno" e, per ognuno, il movimento opposto sullo stesso conto (stesso importo col segno
 * contrario, entro 30 giorni prima o dopo): il bonifico sbagliato e il rimborso che lo restituisce si
 * annullano. Se i candidati alla stessa distanza sono più di uno non ne sceglie nessuno: va etichettato a mano.
 * Ci sono anche, senza abbinamento, quelli con l'etichetta "Non contare".
 */
export function reversals(moves: Movement[], tagged: Map<string, string[]>): Map<string, string | null> {
  const out = new Map<string, string | null>();
  for (const m of moves) if ((tagged.get(m.id) ?? []).some(isExcludeTag)) out.set(m.id, null);
  const marked = moves.filter((m) => (tagged.get(m.id) ?? []).some(isStornoTag)).sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  for (const m of marked) out.set(m.id, null);
  // Due movimenti opposti entrambi etichettati si annullano tra loro
  for (const m of marked) {
    if (out.get(m.id)) continue;
    const pair = marked.find((c) => c.id !== m.id && !out.get(c.id) && c.account === m.account && c.currency === m.currency && Math.abs(c.amount + m.amount) < 0.005);
    if (pair) {
      out.set(m.id, pair.id);
      out.set(pair.id, m.id);
    }
  }
  for (const m of marked) {
    if (out.get(m.id)) continue;
    const cands = moves.filter(
      (c) => c.id !== m.id && !out.has(c.id) && c.account === m.account && c.currency === m.currency && Math.abs(c.amount + m.amount) < 0.005 && dayDiff(c.date, m.date) <= STORNO_DAYS,
    );
    if (!cands.length) continue;
    const best = Math.min(...cands.map((c) => dayDiff(c.date, m.date)));
    const near = cands.filter((c) => dayDiff(c.date, m.date) === best);
    if (near.length !== 1) continue;
    out.set(m.id, near[0].id);
    out.set(near[0].id, m.id);
  }
  return out;
}

export function adjustMoves(moves: Movement[], statuses: CreditStatus[], tagged: Map<string, string[]> = new Map(), oneOffTags: string[] = [], tagCategories: Record<string, string> = {}): Movement[] {
  // Quote degli altri per spesa (crediti nati da quel movimento)
  const shares = new Map<string, number>();
  for (const s of statuses) if (s.credit.moveId) shares.set(s.credit.moveId, (shares.get(s.credit.moveId) ?? 0) + s.credit.amount);
  // Entrate che restituiscono quote già tolte dalle spese
  const back = new Map<string, number>();
  for (const s of statuses) {
    if (!s.credit.moveId) continue;
    s.repaid.forEach((m, i) => back.set(m.id, (back.get(m.id) ?? 0) + (s.repaidParts[i] ?? 0)));
  }
  const skip = reversals(moves, tagged);
  const out: Movement[] = [];
  for (const m of moves) {
    if (skip.has(m.id)) continue; // stornato: né spesa né entrata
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
    const tags = tagged.get(m.id);
    if (tags?.length) {
      const category = tags.map((t) => tagCategories[lower(t)]).find(Boolean);
      x = { ...x, tags, ...(category && m.amount < 0 ? { category } : {}) };
    }
    out.push(x);
  }
  return out;
}

/** Le spese "abituali": senza quelle una tantum. Per medie, spesa abituale e avvisi del budget. */
export const usual = (moves: Movement[]) => moves.filter((m) => !m.oneOff);
