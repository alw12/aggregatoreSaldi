/** Cose strane tra le spese recenti: addebiti doppi, spese insolite, nuove ricorrenti, aumenti. Logica pura (anomalies.test.ts). */

import type { Movement } from "./flows";
import { CATEGORIES, categorize, type CatOpts, type CategoryKey } from "./categories";
import { recurringSpending } from "./budget";
import { TWO_TAG } from "./analysis";
import { displayParty, partyKey } from "./party";

export type Oddity = {
  key: string; // stabile: la stessa cosa non si notifica due volte
  kind: "doppio" | "insolita" | "nuova" | "ricorrente" | "aumento" | "micro";
  text: string;
  party: string; // per il link alla controparte
  date: string;
  /** Solo per le micro-spese: quante e quanto in tutto. */
  count?: number;
  total?: number;
  category?: CategoryKey;
};

/** Micro-spese: almeno `count` acquisti sotto `max` € negli ultimi `days` giorni, nella stessa categoria o allo stesso negozio. */
export type MicroCfg = { count: number; max: number; days: number };
export const MICRO_DEFAULT: MicroCfg = { count: 4, max: 15, days: 7 };
// Commissioni, rate, bollette e abbonamenti sono piccoli e frequenti per natura
const MICRO_SKIP = new Set<string>(["banca", "rate", "casa", "abbonamenti"]);

/** Configurazione salvata → valida (i valori fuori misura tornano ai predefiniti). */
export function microCfg(c?: Partial<MicroCfg> | null): MicroCfg {
  const ok = (v: unknown, min: number, max: number, d: number) => (typeof v === "number" && v >= min && v <= max ? v : d);
  return { count: Math.round(ok(c?.count, 2, 50, MICRO_DEFAULT.count)), max: ok(c?.max, 1, 500, MICRO_DEFAULT.max), days: Math.round(ok(c?.days, 1, 31, MICRO_DEFAULT.days)) };
}

/**
 * Tante piccole spese in pochi giorni: per categoria e, se la sua categoria non è già segnalata, per negozio.
 * La chiave cambia ogni settimana, così l'avviso torna al massimo una volta a settimana.
 */
export function microSpending(moves: Movement[], today: string, cat: CatOpts = {}, cfg: MicroCfg = MICRO_DEFAULT): Oddity[] {
  const small = moves.filter(
    (m) => m.kind === "out" && m.currency === "EUR" && m.amount < 0 && -m.amount < cfg.max && m.date <= today && days(m.date, today) < cfg.days && !m.oneOff,
  );
  const week = Math.floor(Date.parse(`${today}T00:00:00Z`) / (7 * 86_400_000));
  const out: Oddity[] = [];
  const byCat = new Map<CategoryKey, Movement[]>();
  const byShop = new Map<string, Movement[]>();
  for (const m of small) {
    const c = categorize(m, cat);
    if (MICRO_SKIP.has(c)) continue;
    byCat.set(c, [...(byCat.get(c) ?? []), m]);
    const k = partyKey(m.party);
    if (k) byShop.set(k, [...(byShop.get(k) ?? []), m]);
  }
  const flagged = new Set<CategoryKey>();
  const make = (list: Movement[], key: string, what: string, category: CategoryKey) => {
    const total = list.reduce((s, m) => s - m.amount, 0);
    const last = list.reduce((a, m) => (m.date > a.date ? m : a));
    const shops = [...new Set(list.map((m) => displayParty(m.party)))];
    out.push({
      key: `odd:micro:${key}:${week}`,
      kind: "micro",
      party: last.party,
      date: last.date,
      count: list.length,
      total: Math.round(total * 100) / 100,
      category,
      text: `${what}: ${list.length} acquisti sotto ${eur(cfg.max)} in ${cfg.days} giorni, ${eur(total)} in tutto${shops.length > 1 ? ` (${shops.slice(0, 3).join(", ")}${shops.length > 3 ? "…" : ""})` : ""}.`,
    });
  };
  for (const [c, list] of byCat) {
    if (list.length < cfg.count) continue;
    flagged.add(c);
    make(list, `cat:${c}`, CATEGORIES[c]?.label ?? c, c);
  }
  for (const [k, list] of byShop) {
    const c = categorize(list[0], cat);
    if (list.length < cfg.count || flagged.has(c)) continue;
    make(list, `shop:${k}`, displayParty(list[0].party), c);
  }
  return out;
}

/** Si segnalano solo i movimenti degli ultimi giorni: dopo una settimana non è più una novità. */
export const ODD_DAYS = 6;
const DOUBLE_MIN = 10; // sotto, due caffè uguali sono normali
const BIG_NEW = 250; // spesa verso qualcuno mai pagato prima
const UNUSUAL_RATIO = 2.5;
const UNUSUAL_MIN = 50; // al supermercato 40 € invece di 10 è normale

const eur = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" }).format(n);
const days = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** Due acquisti, non un doppione: l'hai detto tu, o hanno etichette diverse. */
const separate = (a: Movement, b: Movement) => {
  const names = (m: Movement) => (m.tags ?? []).map((t) => t.toLocaleLowerCase("it")).sort();
  const [x, y] = [names(a), names(b)];
  const two = TWO_TAG.toLocaleLowerCase("it");
  return x.includes(two) || y.includes(two) || (x.length > 0 && y.length > 0 && x.join("|") !== y.join("|"));
};

export function findOddities(moves: Movement[], today: string, cat: CatOpts = {}, micro: MicroCfg | null = MICRO_DEFAULT): Oddity[] {
  const out: Oddity[] = micro ? microSpending(moves, today, cat, micro) : [];
  const spend = moves.filter((m) => m.kind === "out" && m.currency === "EUR" && m.amount < 0 && m.date <= today).sort((a, b) => a.date.localeCompare(b.date));
  if (!spend.length) return out;
  const firstData = moves.reduce((a, m) => (m.date < a ? m.date : a), today);
  const recent = (m: Movement) => days(m.date, today) <= ODD_DAYS;
  const byParty = new Map<string, Movement[]>();
  for (const m of spend) {
    const k = partyKey(m.party);
    if (k) byParty.set(k, [...(byParty.get(k) ?? []), m]);
  }
  // Parole principali già viste: la banca scrive lo stesso nome in modi diversi ("de anna" / "deanna")
  const mainWord = (k: string) => k.split(" ").find((w) => w.length >= 4) ?? k;
  const firstSeen = new Map<string, string>();
  for (const m of spend) {
    const w = mainWord(partyKey(m.party));
    if (!firstSeen.has(w)) firstSeen.set(w, m.date);
  }
  const installments = cat.installments ?? [];
  const isRate = (m: Movement) => installments.some((i) => Math.abs(-m.amount - i) < 0.005);

  for (const [key, list] of byParty) {
    for (let i = 0; i < list.length; i++) {
      const m = list[i];
      if (!recent(m)) continue;
      const amount = -m.amount;
      const name = displayParty(m.party);

      // Addebito doppio: stesso conto, stesso importo, a 0-2 giorni
      const twin = list.slice(0, i).find((p) => p.account === m.account && Math.abs(p.amount - m.amount) < 0.005 && days(p.date, m.date) <= 2 && !separate(p, m));
      if (twin && amount >= DOUBLE_MIN) {
        out.push({ key: `odd:doppio:${m.id}`, kind: "doppio", party: m.party, date: m.date, text: `${name}: due addebiti uguali da ${eur(amount)} (${twin.date === m.date ? "lo stesso giorno" : "a pochi giorni"}). Controlla che non sia un doppione; se sono due acquisti, dagli l’etichetta “${TWO_TAG}”.` });
        continue;
      }
      if (isRate(m) || m.oneOff) continue;
      const before = list.slice(0, i).map((p) => -p.amount);
      // Spesa insolita: molto più del solito con la stessa controparte
      if (before.length >= 3) {
        const usual = median(before);
        if (amount > usual * UNUSUAL_RATIO && amount - usual >= UNUSUAL_MIN)
          out.push({ key: `odd:insolita:${m.id}`, kind: "insolita", party: m.party, date: m.date, text: `${name}: ${eur(amount)}, di solito ${eur(usual)}.` });
      } else if (!before.length && amount >= BIG_NEW && days(firstData, m.date) > 30 && firstSeen.get(mainWord(key)) === m.date) {
        // Spesa grande verso qualcuno mai pagato prima (nei mesi letti)
        out.push({ key: `odd:nuova:${m.id}`, kind: "nuova", party: m.party, date: m.date, text: `Spesa di ${eur(amount)} a ${name}, mai pagato prima.` });
      }
    }

    // Aumento di prezzo: due addebiti mensili uguali, poi uno più caro
    const seq = list.filter((m, i) => !(i > 0 && Math.abs(list[i - 1].amount - m.amount) < 0.005 && days(list[i - 1].date, m.date) <= 3));
    if (seq.length >= 3) {
      const [a, b, c] = seq.slice(-3);
      const monthly = [days(a.date, b.date), days(b.date, c.date)].every((g) => g >= 20 && g <= 40);
      if (monthly && recent(c) && Math.abs(a.amount - b.amount) < 0.005 && -c.amount > -b.amount + 0.005 && -c.amount < -b.amount * 1.5)
        out.push({
          key: `odd:aumento:${c.id}`,
          kind: "aumento",
          party: c.party,
          date: c.date,
          text: `${displayParty(c.party)} è passato da ${eur(-b.amount)} a ${eur(-c.amount)} al mese.`,
        });
    }
  }

  // Nuova spesa ricorrente: è passata per la seconda volta e prima dei mesi letti non c'era
  for (const r of recurringSpending(moves, today, cat)) {
    if (r.months !== 2 || r.every || days(r.last, today) > ODD_DAYS || days(firstData, r.first) <= 35) continue;
    out.push({ key: `odd:ricorrente:${r.key}:${r.last}`, kind: "ricorrente", party: r.party, date: r.last, text: `Nuova spesa ricorrente: ${displayParty(r.party)}, ${eur(r.amount)} al mese.` });
  }
  return out.sort((a, b) => b.date.localeCompare(a.date));
}
