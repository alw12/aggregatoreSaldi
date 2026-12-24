/**
 * Quanto costano i conti correnti: canoni, commissioni su bonifici e addebiti SEPA, bolli e prelievi,
 * riconosciuti dalla descrizione, con i cashback e i rimborsi del canone tolti. Costo annuo per banca e voce,
 * e un suggerimento quando un servizio che si paga su un conto è gratis su un altro dei tuoi.
 * Logica pura (testata in bank-costs.test.ts).
 */

import type { Movement } from "./flows";
import { BANK_COST } from "./categories";
import { MIN_SALARY, SALARY_RE } from "./salary";

/** Sotto questo canone annuo non si propone di chiudere un conto che usi. */
const WORTH_CLOSING = 50;

export type CostItem = "canone" | "bonifico" | "domiciliazione" | "bollo" | "prelievo" | "carta" | "altro";

export const COST_LABELS: Record<CostItem, string> = {
  canone: "Canone del conto",
  bonifico: "Commissioni sui bonifici",
  domiciliazione: "Commissioni sugli addebiti SEPA",
  bollo: "Imposta di bollo",
  prelievo: "Commissioni sui prelievi",
  carta: "Canone o costi della carta",
  altro: "Altre spese e commissioni",
};

/** Voce di costo di un'uscita, o null se non è un costo della banca. */
export function costItem(m: Pick<Movement, "party" | "amount"> & { info?: Movement["info"] }): CostItem | null {
  if (m.amount >= 0) return null;
  const t = `${m.party} ${m.info?.text ?? ""}`;
  if (!BANK_COST.test(m.party) && !BANK_COST.test(m.info?.text ?? "")) return null;
  if (/domiciliazion|addebito diretto|\bsdd\b|\bsepa\b.*addebit/i.test(t)) return "domiciliazione";
  if (/bonific|postagiro|giroconto/i.test(t)) return "bonifico";
  if (/bollo/i.test(t)) return "bollo";
  if (/prelievo|\batm\b/i.test(t)) return "prelievo";
  if (/canone (carta|mensile carta)|costo carta|carta/i.test(t) && !/canone( mensile)?( del)? conto/i.test(t)) return "carta";
  if (/canone/i.test(t)) return "canone";
  return "altro";
}

/** Cashback e rimborsi di canone o commissioni: riducono il costo. */
export const isCostRefund = (m: Pick<Movement, "party" | "amount">) => m.amount > 0 && /(cashback|rimborso|storno|sconto).*(canone|commission|spese)|(canone|commission).*(cashback|rimborso|storno)/i.test(m.party);

// Le operazioni che possono costare, per capire se su un altro conto sono gratis
const OPS: { item: CostItem; re: RegExp; out: boolean }[] = [
  { item: "bonifico", re: /^(bonifico|postagiro|sepa credit|sct\b|bonif\.)|bonifico (a|a favore|disposto|istantaneo)|transfer to/i, out: true },
  { item: "domiciliazione", re: /domiciliazion|addebito diretto|\bsdd\b|direct debit/i, out: true },
  { item: "prelievo", re: /prelievo|\batm\b|cash withdrawal/i, out: true },
];

const bankOf = (account: string) => account.split(",")[0].trim();
const r2 = (n: number) => Math.round(n * 100) / 100;
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

export type CostLine = { item: CostItem; label: string; count: number; total: number; yearly: number; last: string };
export type BankCost = {
  bank: string;
  total: number; // nel periodo letto, già tolti i rimborsi
  refunds: number;
  yearly: number; // stima annua
  monthly: number;
  lines: CostLine[];
  ops: Partial<Record<CostItem, number>>; // operazioni dello stesso tipo viste nel periodo (anche gratis)
};
export type Suggestion = { from: string; to: string; item: CostItem; yearly: number; text: string };
export type BankCosts = { from: string; to: string; months: number; banks: BankCost[]; total: number; yearly: number; suggestions: Suggestion[] };

const eur = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" }).format(n);

/**
 * Costi degli ultimi 12 mesi letti (o di quanto c'è): la stima annua è il costo diviso i mesi coperti, per 12.
 * `banks` sono tutte le banche collegate, anche quelle senza costi, per i confronti.
 */
export function bankCosts(moves: Movement[], today: string, banks: string[] = []): BankCosts {
  const since = `${Number(today.slice(0, 4)) - 1}${today.slice(4)}`;
  const inWindow = moves.filter((m) => m.currency === "EUR" && m.date > since && m.date <= today && !m.info?.pending);
  const first = inWindow.reduce((a, m) => (m.date < a ? m.date : a), today);
  const months = Math.max(1, (daysBetween(first, today) + 1) / 30.44);
  const map = new Map<string, BankCost>();
  const get = (bank: string) => {
    let b = map.get(bank);
    if (!b) map.set(bank, (b = { bank, total: 0, refunds: 0, yearly: 0, monthly: 0, lines: [], ops: {} }));
    return b;
  };
  for (const name of banks) get(name);
  for (const m of inWindow) {
    const bank = bankOf(m.account);
    const item = costItem(m);
    if (item) {
      const b = get(bank);
      let line = b.lines.find((l) => l.item === item);
      if (!line) b.lines.push((line = { item, label: COST_LABELS[item], count: 0, total: 0, yearly: 0, last: m.date }));
      line.count++;
      line.total = r2(line.total - m.amount);
      if (m.date > line.last) line.last = m.date;
      continue;
    }
    if (isCostRefund(m)) {
      const b = get(bank);
      b.refunds = r2(b.refunds + m.amount);
      continue;
    }
    if (m.amount < 0)
      for (const op of OPS)
        if (op.re.test(m.party) || op.re.test(m.info?.text ?? "")) {
          const b = get(bank);
          b.ops[op.item] = (b.ops[op.item] ?? 0) + 1;
          break;
        }
  }
  const list = [...map.values()].map((b) => {
    // I rimborsi del canone tolgono dalla voce canone
    const canone = b.lines.find((l) => l.item === "canone");
    const lines = b.lines
      .map((l) => {
        const total = l === canone ? Math.max(0, r2(l.total - b.refunds)) : l.total;
        return { ...l, total, yearly: r2((total / months) * 12) };
      })
      .sort((a, x) => x.yearly - a.yearly || a.item.localeCompare(x.item));
    const total = r2(lines.reduce((s, l) => s + l.total, 0) + (canone ? 0 : -b.refunds));
    const net = Math.max(0, total);
    // Le operazioni con commissione contano anche loro come operazioni di quel tipo
    const ops = { ...b.ops };
    for (const l of lines) if (l.item === "bonifico" || l.item === "domiciliazione" || l.item === "prelievo") ops[l.item] = Math.max(ops[l.item] ?? 0, l.count);
    return { ...b, lines, ops, total: net, yearly: r2((net / months) * 12), monthly: r2(net / months) };
  });
  // Suggerimenti: un servizio a pagamento qui, usato gratis su un altro conto
  const suggestions: Suggestion[] = [];
  // Ci arriva lo stipendio o ci passano addebiti diretti: chiuderlo costa più lavoro di pochi euro di canone
  const inUse = (bank: string) => inWindow.some((m) => bankOf(m.account) === bank && ((m.amount >= MIN_SALARY && SALARY_RE.test(`${m.party} ${m.info?.text ?? ""}`)) || (m.amount < 0 && !costItem(m) && OPS[1].re.test(`${m.party} ${m.info?.text ?? ""}`))));
  for (const b of list) {
    for (const l of b.lines) {
      if (l.item !== "bonifico" && l.item !== "domiciliazione" && l.item !== "prelievo" && l.item !== "canone") continue;
      const free = list.filter((o) => o.bank !== b.bank && !o.lines.some((x) => x.item === l.item) && (l.item === "canone" || (o.ops[l.item] ?? 0) > 0));
      if (!free.length || l.yearly < 1) continue;
      if (l.item === "canone" && l.yearly < WORTH_CLOSING && inUse(b.bank)) continue;
      const to = free.sort((a, x) => (x.ops[l.item] ?? 0) - (a.ops[l.item] ?? 0))[0];
      const text =
        l.item === "canone"
          ? inUse(b.bank)
            ? `${b.bank} costa ${eur(l.yearly)} l'anno di canone, ${to.bank} non te lo fa pagare. Prima di chiuderlo vanno spostati lo stipendio e gli addebiti che passano da lì.`
            : `${b.bank} costa ${eur(l.yearly)} l'anno di canone, ${to.bank} non te lo fa pagare: se ${b.bank} non ti serve per altro, valuta di tenere lì solo il minimo o di chiuderlo.`
          : l.item === "domiciliazione"
            ? `Su ${b.bank} gli addebiti diretti costano ${eur(l.yearly)} l'anno (${l.count} nel periodo); su ${to.bank} ne hai già e sono gratis: sposta lì le domiciliazioni.`
            : l.item === "bonifico"
              ? `Su ${b.bank} i bonifici costano ${eur(l.yearly)} l'anno (${l.count} nel periodo); da ${to.bank} li fai gratis: falli da lì.`
              : `Su ${b.bank} i prelievi costano ${eur(l.yearly)} l'anno; con ${to.bank} li fai gratis.`;
      suggestions.push({ from: b.bank, to: to.bank, item: l.item, yearly: l.yearly, text });
    }
  }
  const sorted = list.sort((a, x) => x.yearly - a.yearly || a.bank.localeCompare(x.bank));
  return {
    from: first,
    to: today,
    months: Math.round(months * 10) / 10,
    banks: sorted,
    total: r2(sorted.reduce((s, b) => s + b.total, 0)),
    yearly: r2(sorted.reduce((s, b) => s + b.yearly, 0)),
    suggestions: suggestions.sort((a, x) => x.yearly - a.yearly),
  };
}
