/**
 * Arrivo dello stipendio: quale entrata è lo stipendio, quanto proporre di mettere da parte e il testo
 * del messaggio Telegram. Logica pura (testata in salary.test.ts); invio e Redis sono in salary-alerts.ts.
 */

import { periodName } from "./period";
import type { Movement } from "./flows";
import type { Goal } from "./goals";
import { partyKey } from "./party";
import { escapeHtml, money } from "./spend-notify";

/** Parole con cui le banche e i datori di lavoro scrivono lo stipendio nella causale. */
export const SALARY_RE = /stipend|emolument|retribuz|salar|cedolin|busta paga|competenze|mensilit|tredicesim|quattordicesim|payroll|\bwages?\b|\bnetto\b.*\bmese\b/i;
/** Sotto questa cifra un'entrata non si considera stipendio (rimborsi, regali, vendite). */
export const MIN_SALARY = 400;
/** Si avvisano solo gli stipendi accreditati negli ultimi giorni. */
export const RECENT_DAYS = 4;

const dayDiff = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
const shiftDay = (iso: string, days: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

const isIncome = (m: Movement) => m.kind === "in" && m.currency === "EUR" && m.amount >= MIN_SALARY;

/** Accrediti precedenti dallo stesso pagatore con un importo simile, in mesi diversi da quello di `m`. */
function earlierPays(m: Movement, all: Movement[]): Movement[] {
  const key = partyKey(m.party);
  if (!key) return [];
  return all
    .filter((p) => p.id !== m.id && isIncome(p) && p.date < m.date && p.date.slice(0, 7) !== m.date.slice(0, 7))
    .filter((p) => dayDiff(p.date, m.date) <= 100 && partyKey(p.party) === key && p.amount >= m.amount * 0.6 && p.amount <= m.amount * 1.6)
    .sort((a, b) => b.date.localeCompare(a.date));
}

/**
 * È lo stipendio: un'entrata di almeno MIN_SALARY € che lo dice nella descrizione, oppure che arriva dallo
 * stesso pagatore, con un importo simile, già in un mese precedente (negli ultimi 100 giorni).
 */
export function isSalary(m: Movement, all: Movement[]): boolean {
  if (!isIncome(m)) return false;
  if (SALARY_RE.test(`${m.party} ${m.info?.text ?? ""}`)) return true;
  return earlierPays(m, all).length > 0;
}

/** Lo stipendio prima di `m` dallo stesso pagatore, per il confronto. */
export function previousSalary(m: Movement, all: Movement[]): Movement | null {
  return earlierPays(m, all)[0] ?? null;
}

/** Gli stipendi da comunicare: accreditati negli ultimi giorni e non prima del giorno di attivazione `since`. */
export function newSalaries(moves: Movement[], since: string, today: string): Movement[] {
  const recent = shiftDay(today, -RECENT_DAYS);
  const cutoff = since > recent ? since : recent;
  return moves.filter((m) => m.date >= cutoff && m.date <= today && !m.info?.pending && isSalary(m, moves)).sort((a, b) => a.date.localeCompare(b.date));
}

/** Impronta che resta uguale se la banca cambia l'id del movimento (da "in attesa" a contabilizzato). */
export const salaryKey = (m: Movement) => `${m.account}|${Math.round(m.amount * 100)}|${m.date.slice(0, 7)}`;

export type SavePlan = {
  amount: number;
  /** Da dove viene la cifra: le rate mensili degli obiettivi, l'obiettivo di risparmio del Budget o il 20%. */
  source: "goals" | "budget" | "share";
  items: { name: string; amount: number }[];
};

const monthsBetween = (from: string, to: string) => {
  const [fy, fm] = from.split("-").map(Number);
  const [ty, tm] = to.split("-").map(Number);
  return (ty - fy) * 12 + (tm - fm);
};
const round10 = (n: number) => Math.max(10, Math.round(n / 10) * 10);

/**
 * Quanto mettere da parte appena arriva lo stipendio: la somma delle quote mensili degli obiettivi ancora
 * aperti (quella indicata, o per gli obiettivi a mano quanto manca diviso i mesi alla scadenza); altrimenti
 * l'obiettivo di risparmio del Budget; altrimenti il 20% dello stipendio. Mai più dello stipendio.
 */
export function savePlan(salary: number, goals: Goal[], budgetGoal: number | null, today: string): SavePlan {
  const month = today.slice(0, 7);
  const items: SavePlan["items"] = [];
  for (const g of goals) {
    if (g.deadline && g.deadline < month) continue;
    if (g.link.kind === "manual" && g.saved >= g.target) continue;
    let amount = g.monthly && g.monthly > 0 ? g.monthly : null;
    if (!amount && g.link.kind === "manual" && g.deadline) amount = (g.target - g.saved) / Math.max(1, monthsBetween(month, g.deadline));
    if (amount && amount > 0) items.push({ name: g.name, amount: Math.round(amount) });
  }
  const sum = items.reduce((s, i) => s + i.amount, 0);
  if (sum > 0) return { amount: Math.min(salary, sum), source: "goals", items };
  if (budgetGoal && budgetGoal > 0) return { amount: Math.min(salary, Math.round(budgetGoal)), source: "budget", items: [] };
  return { amount: Math.min(salary, round10(salary * 0.2)), source: "share", items: [] };
}

/** Il mese dei conti che lo stipendio ha appena chiuso; `prevSaved` null se quello prima non è intero. */
export type ClosedMonth = { month: string; income: number; spending: number; saved: number; prevSaved: number | null };

function closedLines(c: ClosedMonth): string[] {
  const eur = (n: number) => escapeHtml(money(Math.abs(n)));
  const diff = c.prevSaved === null ? null : Math.round((c.saved - c.prevSaved) * 100) / 100;
  const versus = diff === null || Math.abs(diff) < 1 ? "" : `, ${diff > 0 ? "+" : "−"}${eur(diff)} sul mese prima`;
  return ["", `<b>Com'è andato ${periodName(c.month)}</b>`, `Entrati ${eur(c.income)}, usciti ${eur(c.spending)}: ${c.saved >= 0 ? `risparmiati <b>${eur(c.saved)}</b>` : `spesi ${eur(c.saved)} più di quanto è entrato`}${versus}.`];
}

/** Messaggio Telegram (HTML) per lo stipendio appena arrivato: com'è andato il mese chiuso e quanto mettere da parte. */
export function salaryMessage(m: Movement, plan: SavePlan, prev: Movement | null, closed: ClosedMonth | null = null): string {
  const lines = [`<b>È arrivato lo stipendio: ${escapeHtml(money(m.amount))}</b>`, `Su ${escapeHtml(m.account)}.`];
  if (prev) {
    const diff = Math.round((m.amount - prev.amount) * 100) / 100;
    if (Math.abs(diff) >= 1) lines.push(`${diff > 0 ? "+" : "−"}${escapeHtml(money(Math.abs(diff)))} rispetto al precedente.`);
  }
  if (closed) lines.push(...closedLines(closed));
  lines.push("", `Metti subito da parte <b>${escapeHtml(money(plan.amount))}</b>?`);
  if (plan.source === "goals") for (const i of plan.items) lines.push(`• ${escapeHtml(i.name)}: ${escapeHtml(money(i.amount))}`);
  else if (plan.source === "budget") lines.push("È il tuo obiettivo di risparmio del mese, in Budget.");
  else lines.push("È il 20% dello stipendio: per una cifra tua, crea un obiettivo o metti l'obiettivo di risparmio in Budget.");
  const left = m.amount - plan.amount;
  lines.push("", `Prima si mette da parte, poi si spende: restano ${escapeHtml(money(left))} per il mese.`);
  return lines.join("\n");
}
