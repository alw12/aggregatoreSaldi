/**
 * L'assistente del budget: il messaggio Telegram del lunedì (e del comando /assistente). Non solo i numeri
 * ma cosa farne: quanto puoi ancora spendere al giorno, cosa ha sforato, cosa sta per passare, quali tetti
 * non tornano con la spesa di tutti i giorni e dove conviene tagliare. Logica pura (budget-coach.test.ts).
 */

import type { Movement } from "./flows";
import { CATEGORIES, categorize, type CatOpts, type CategoryKey } from "./categories";
import { budgetLines, forecastMonth, recurringDue, recurringSpending, usualByCategory, type BudgetSettings } from "./budget";
import { displayParty } from "./party";
import { escapeHtml as h, money } from "./spend-notify";
import { CALENDAR, periodDay, periodDays, periodEnd, periodName, periodOf, type PeriodCfg } from "./period";

export type CoachInput = {
  moves: Movement[];
  limits: BudgetSettings["limits"];
  goal: number | null;
  today: string;
  cat?: CatOpts;
  p?: PeriodCfg;
};

/** Spese su cui si può agire in fretta: le altre (casa, rate, abbonamenti) si cambiano con un contratto. */
const FLEXIBLE: CategoryKey[] = ["ristoranti", "shopping", "spesa", "altro", "trasporti"];
/** Un tetto sotto la spesa abituale di oltre il 20% (e di almeno 20 €) si sfora quasi ogni mese. */
const LOW_CAP = 0.8;
const LOW_CAP_MIN = 20;

const eur = (n: number) => h(money(n));
const eur0 = (n: number) => h(new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: "always" }).format(n));
const signed0 = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${eur0(Math.abs(n))}`;
const shortDay = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("it-IT", { day: "numeric", month: "short", timeZone: "UTC" });
const shift = (iso: string, days: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
/** "l'8 dic", "l'11 dic", "il 15 dic" */
const onDay = (iso: string) => `${[8, 11].includes(Number(iso.slice(8, 10))) ? "l'" : "il "}${shortDay(iso)}`;
const list = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} e ${xs.at(-1)}`);

/** Uscite (spese vere, in euro) dal giorno `from` al giorno `to` compresi, per categoria. */
function spentBetween(moves: Movement[], from: string, to: string, cat: CatOpts): { total: number; top: { key: CategoryKey; total: number } | null } {
  const by = new Map<CategoryKey, number>();
  let total = 0;
  for (const m of moves) {
    if (m.kind !== "out" || m.currency !== "EUR" || m.amount >= 0 || m.date < from || m.date > to) continue;
    total -= m.amount;
    const k = categorize(m, cat);
    by.set(k, (by.get(k) ?? 0) - m.amount);
  }
  const top = [...by].sort((a, b) => b[1] - a[1])[0];
  return { total, top: top ? { key: top[0], total: top[1] } : null };
}

/** Il messaggio dell'assistente, in HTML di Telegram. */
export function coachMessage({ moves, limits, goal, today, cat = {}, p = CALENDAR }: CoachInput): string {
  const month = periodOf(today, p);
  const f = forecastMonth(moves, today, p);
  const due = recurringDue(recurringSpending(moves, today, cat), today, p);
  const dueTotal = due.reduce((s, r) => s + r.amount, 0);
  const lines = budgetLines(moves, limits, today, cat, p);
  const usual = usualByCategory(moves, today, cat, p);
  // Quota di mese passata: un tetto al 70% a metà mese va guardato, al 70% a fine mese no
  const pace = Math.min(1, periodDay(today, p) / periodDays(month, p));

  const out: string[] = [];
  out.push(`🧭 <b>Il tuo budget</b> · ${periodName(month)}`);
  out.push(`${f.daysLeft} ${f.daysLeft === 1 ? "giorno" : "giorni"} alla fine del mese dei conti (${shortDay(periodEnd(month, p))})`);

  // La settimana appena passata, contro quella prima
  const week = spentBetween(moves, shift(today, -7), shift(today, -1), cat);
  const prev = spentBetween(moves, shift(today, -14), shift(today, -8), cat);
  if (week.total > 0 || prev.total > 0) {
    const top = week.top ? `, soprattutto ${h(CATEGORIES[week.top.key].label)} (${eur0(week.top.total)})` : "";
    out.push("", `📆 Negli ultimi 7 giorni hai speso <b>${eur0(week.total)}</b>${prev.total > 0 ? ` (i 7 prima ${eur0(prev.total)})` : ""}${top}.`);
  }

  // Quanto si può ancora spendere: come nella pagina Budget (entrate previste − obiettivo − spese fatte − fisse in arrivo)
  let short = 0;
  if (f.basis > 0) {
    if (goal !== null && goal > 0) {
      const available = f.income.expected - goal - f.spending.sofar - dueTotal;
      if (available > 0) {
        const daily = available / Math.max(1, f.daysLeft);
        out.push("", `🎯 Per mettere da parte ${eur0(goal)} puoi spendere ancora <b>${eur0(available)}</b>: circa <b>${eur0(daily)} al giorno</b>, ${eur0(daily * 7)} a settimana.`);
      } else {
        short = -available;
        out.push("", `⚠️ Questo mese l'obiettivo di ${eur0(goal)} non si raggiunge: anche senza altre spese mancano <b>${eur0(short)}</b>.`);
      }
    }
    out.push(`📈 Previsione di fine mese: risparmio ${eur0(f.saved)}, conto ${signed0(f.balance)} (entrate ${eur0(f.income.expected)}, uscite ${eur0(f.spending.expected)}).`);
    if (goal === null || goal <= 0) out.push("Imposta un obiettivo di risparmio nella pagina Budget: ti dirò quanto puoi spendere al giorno.");
    // Quanto manca per mettere da parte l'obiettivo senza intaccare il conto
    if (goal && f.income.expected - f.spending.expected < goal) short = Math.max(short, goal - (f.income.expected - f.spending.expected));
  } else {
    out.push("", "Per la previsione servono almeno un mese intero di movimenti: intanto guarda i tetti qui sotto.");
  }

  // Tetti sforati e da tenere d'occhio
  const over = lines.filter((l) => l.spent > l.limit);
  const near = lines.filter((l) => l.spent <= l.limit && (l.spent / l.limit >= 0.8 || (l.spent / l.limit >= 0.5 && l.spent / l.limit > pace + 0.2)));
  if (over.length || near.length) out.push("");
  if (over.length) out.push(`🔴 Oltre il tetto: ${list(over.map((l) => `${h(l.label)} ${eur0(l.spent)} su ${eur0(l.limit)}`))}.`);
  if (near.length)
    out.push(`🟠 Da tenere d'occhio: ${list(near.map((l) => `${h(l.label)} al ${Math.round((l.spent / l.limit) * 100)}%`))} (il mese è al ${Math.round(pace * 100)}%).`);

  // Spese fisse che devono ancora passare
  if (due.length) {
    const first = due.slice(0, 4).map((d) => `${h(displayParty(d.party))} ${eur(d.amount)} ${onDay(d.next)}`);
    out.push("", `📅 Ancora in arrivo (${eur0(dueTotal)}): ${list(first)}${due.length > 4 ? ` e altre ${due.length - 4}` : ""}.`);
  }

  // Tetti che non tornano: troppo bassi per come spendi di solito
  const low = lines.filter((l) => l.usual !== null && l.limit < l.usual * LOW_CAP && l.usual - l.limit >= LOW_CAP_MIN);
  if (low.length)
    out.push("", `✏️ Tetti sotto la tua spesa normale: ${list(low.map((l) => `${h(l.label)} ${eur0(l.limit)} (di solito ${eur0(l.usual!)})`))}. O li alzi in Budget, o decidi dove tagliare davvero.`);

  // Dove conviene tagliare quando l'obiettivo non torna: la spesa flessibile più grande
  if (short > 0) {
    const pick = FLEXIBLE.map((k) => ({ k, usual: usual.get(k) ?? 0 })).sort((a, b) => b.usual - a.usual)[0];
    if (pick && pick.usual >= 50) {
      const third = pick.usual / 3;
      out.push("", `💡 Per rientrare: ${h(CATEGORIES[pick.k].label)} ti costa di solito ${eur0(pick.usual)} al mese. Un terzo in meno vale ${eur0(third)}${third >= short ? ", abbastanza per l'obiettivo" : ""}.`);
    }
  }
  return out.join("\n");
}
