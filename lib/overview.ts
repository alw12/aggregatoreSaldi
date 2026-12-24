import "server-only";
import { loadDashboard, type BankView, type LoadOptions } from "./data";
import type { PsuHeaders } from "./eb";
import { listAccountPrefs } from "./account-prefs";
import { orderManual, type AccountPrefs } from "./accounts";
import { loadPortfolio, type HoldingView } from "./portfolio";
import { loadBonds, type BondView } from "./bonds";
import { loadCards, type CreditCardView } from "./cards";
import { listManualAccounts, type ManualAccount } from "./manual";
import { listDebts, type Debt } from "./debts";
import { debtOwed } from "./loan";
import { listPossessions, type Possession } from "./beni";
import { getPublicPension, listPensionFunds, type PensionFund, type PublicPension } from "./pension";
import { fundView, summarizeFunds, type PensionFundView } from "./pension-calc";
import { loadHistory, todayRome, type Snapshot } from "./history";
import { loadMovements } from "./transactions";
import { analysisMoves } from "./analysis-store";
import type { Movement } from "./flows";
import { getBudget } from "./budget-store";
import { listCatRules, listPatterns } from "./cat-store";
import type { CatRules, PatternRule } from "./categories";
import { EMPTY_BUDGET, type BudgetSettings } from "./budget";
import { investInTransit, topUpsInTransit, type TransitItem } from "./in-transit";
import { listSubMarks } from "./extras-store";
import { closedSubs } from "./sub-reminders";
import { listGoals } from "./goal-store";
import type { Goal } from "./goals";
import { getPayslipSettings, listPayslips } from "./payslip-store";
import { getAtm } from "./withdrawal-store";

/** Tutti i dati dell'app in una volta, con gli stessi totali della Panoramica. */
export type Overview = {
  banks: BankView[];
  manual: ManualAccount[];
  /** Nome, ordine, soglia e "nascosto" dei conti (quelli delle banche sono già in `banks`). */
  prefs?: AccountPrefs;
  holdings: HoldingView[];
  portfolioError: string | null;
  bonds: BondView[];
  cards: CreditCardView[];
  debts: Debt[];
  beni: Possession[];
  /** Previdenza: fondi pensione (fuori dal patrimonio netto) e stima della pensione pubblica. */
  /** Con i versamenti mensili arrivati dopo l'ultimo aggiornamento già sommati. */
  pensionFunds: PensionFundView[];
  publicPension: PublicPension | null;
  /**
   * Movimenti dalla cache (vuoto se scaduta) per budget, medie e avvisi: spese divise alla tua quota netta,
   * senza le restituzioni, con le spese una tantum segnate (analysis.ts). Quelli della banca in `rawMoves`.
   */
  moves: Movement[];
  rawMoves: Movement[];
  budget: BudgetSettings;
  catRules: CatRules;
  catPatterns: PatternRule[];
  /** Spese fisse chiuse o escluse a mano (chiave → ultimo giorno in cui valgono). */
  closed?: Record<string, string>;
  goals?: Goal[];
  /** I prelievi al bancomat passano al conto Contanti? */
  atmOn?: boolean;
  /** Ricariche arrivate e non ancora addebitate (tolte dalla liquidità) e acquisti addebitati non ancora in portafoglio (aggiunti agli investimenti). */
  transit?: { cash: TransitItem[]; invest: TransitItem[] };
  history: Snapshot[];
  failed: number; // conti non letti, esclusi dai totali
  refreshing: boolean; // qualche banca è in rilettura in background
  accountsCount: number;
  oldestFetch: string | null; // lettura più vecchia tra le banche collegate
  otherCurrencies: [string, number][]; // saldi non in EUR, fuori dal totale
  isEmpty: boolean;
  /** Fotografia di oggi; null se qualcosa non è stato letto, per non registrare buchi nello storico. */
  today: Omit<Snapshot, "date"> | null;
  /** Storico con la fotografia di oggi già al suo posto. */
  days: Snapshot[];
  totals: {
    cash: number; // solo EUR
    liquid: number; // conti + buoni postali: investiti, ma si possono riavere quando si vuole
    holdings: number;
    holdingsCost: number | null; // solo posizioni con prezzo di carico
    holdingsGain: number | null;
    bonds: number;
    invested: number;
    beni: number;
    cards: number;
    debts: number;
    net: number; // come in Panoramica: liquidità + investito − carte − debiti
    netWithBeni: number;
    pension: number; // valore dei fondi pensione, fuori dal netto
    pensionContributed: number | null; // solo fondi con il versato noto
    pensionGain: number | null;
  };
};

export async function loadOverview(psu: PsuHeaders, opts: LoadOptions = {}): Promise<Overview> {
  const [banks, portfolio, bonds, cards, manualList, history, { moves, debts }, beni, budget, catRules, pensionFunds, publicPension, catPatterns, prefs, marks, goals, atm, slips, payslipSettings] = await Promise.all([
    loadDashboard(psu, opts),
    loadPortfolio().then(
      (holdings) => ({ holdings, error: null }),
      (e: unknown) => ({ holdings: [] as HoldingView[], error: e instanceof Error ? e.message : String(e) }),
    ),
    loadBonds(),
    loadCards(),
    listManualAccounts(),
    loadHistory().catch(() => [] as Snapshot[]),
    // Movimenti solo dalla cache (nessuna lettura in banca): scalano le rate passate prima di leggere i debiti
    loadMovements(null)
      .catch(() => null)
      .then(async (mv) => ({ moves: mv?.moves ?? [], debts: await listDebts() })),
    listPossessions(),
    getBudget().catch(() => EMPTY_BUDGET),
    listCatRules().catch(() => ({}) as CatRules),
    listPensionFunds().catch(() => [] as PensionFund[]),
    getPublicPension().catch(() => null),
    listPatterns().catch(() => [] as PatternRule[]),
    listAccountPrefs().catch(() => ({}) as AccountPrefs),
    listSubMarks(),
    listGoals().catch(() => [] as Goal[]),
    getAtm(),
    listPayslips().catch(() => []),
    getPayslipSettings().catch(() => ({ pensionFundId: null })),
  ]);
  const manual = orderManual(manualList, prefs);

  const adjusted = await analysisMoves(moves).catch(() => moves);
  const sum = <T,>(xs: T[], f: (x: T) => number) => xs.reduce((s, x) => s + f(x), 0);
  const eurAccounts = banks.flatMap((b) => b.accounts).filter((a) => a.currency === "EUR" && a.amount !== null);
  const date = todayRome();
  const romeDay = (iso: string) => todayRome(new Date(iso));
  const synced = portfolio.holdings.map((h) => h.updatedAt).sort().at(-1);
  const transit = {
    cash: topUpsInTransit(moves, banks.flatMap((b) => b.accounts.map((a) => ({ name: `${b.bank}, ${a.label}`, manualAt: a.manualAt ? romeDay(a.manualAt) : null }))), date),
    invest: investInTransit(moves, synced ? romeDay(synced) : null, date),
  };
  const onAccounts = sum(eurAccounts, (a) => a.amount ?? 0) + sum(manual.filter((a) => a.currency === "EUR"), (a) => a.amount);
  // Le ricariche non ancora addebitate si vedono su due conti: contano una volta
  const inTransit = sum(transit.cash, (x) => x.amount);
  const cash = onAccounts - inTransit;
  const holdings = sum(portfolio.holdings, (h) => h.value ?? 0) + sum(transit.invest, (x) => x.amount);
  const withCost = portfolio.holdings.filter((h) => h.gain !== null);
  const bondsValue = sum(bonds, (b) => b.value);
  const beniValue = sum(beni, (p) => p.value);
  const funds = pensionFunds.map((f) => fundView(f, date, f.id === payslipSettings.pensionFundId ? slips : []));
  const pension = summarizeFunds(funds);
  const cardsDebt = sum(cards, (c) => c.balance);
  // Con il contratto conta il capitale residuo, non la somma delle rate che mancano (dentro ci sono gli interessi futuri)
  const debtsTotal = sum(debts, (d) => debtOwed(d, date));
  const invested = holdings + bondsValue;
  const net = cash + invested - cardsDebt - debtsTotal;

  const other = new Map<string, number>();
  for (const a of banks.flatMap((b) => b.accounts)) if (a.amount !== null && a.currency !== "EUR") other.set(a.currency, (other.get(a.currency) ?? 0) + a.amount);
  for (const a of manual) if (a.currency !== "EUR") other.set(a.currency, (other.get(a.currency) ?? 0) + a.amount);
  const failed = banks.reduce((n, b) => n + b.accounts.filter((a) => a.amount === null).length, 0);
  const isEmpty =
    banks.length === 0 && portfolio.holdings.length === 0 && bonds.length === 0 && cards.length === 0 && manual.length === 0 && debts.length === 0;
  const complete = !isEmpty && failed === 0 && !portfolio.error && portfolio.holdings.every((h) => h.value !== null);
  const accountPoints = [
    ...banks.flatMap((b) => b.accounts.filter((a) => a.currency === "EUR" && a.amount !== null).map((a) => ({ id: a.uid, name: `${b.bank}, ${a.label}`, amount: a.amount ?? 0 }))),
    ...manual.filter((a) => a.currency === "EUR").map((a) => ({ id: `m:${a.id}`, name: a.name, amount: a.amount })),
  ];
  // Guadagno di oggi sugli investimenti: posizioni con prezzo di carico e buoni (valore netto − sottoscritto)
  const invGain = withCost.length || bonds.length ? sum(withCost, (h) => h.gain ?? 0) + sum(bonds, (b) => b.value - b.capital) : undefined;
  const today = complete ? { total: net, cash, invested, cards: cardsDebt, debts: debtsTotal, accounts: accountPoints, ...(invGain !== undefined ? { invGain } : {}) } : null;
  const days = [
    ...history.filter((s) => s.date !== date),
    ...(today ? [{ date, ...today }] : history.filter((s) => s.date === date)),
  ];

  return {
    banks,
    manual,
    prefs,
    holdings: portfolio.holdings,
    portfolioError: portfolio.error,
    bonds,
    cards,
    debts,
    beni,
    pensionFunds: funds,
    publicPension,
    moves: adjusted,
    rawMoves: moves,
    budget,
    catRules,
    catPatterns,
    closed: closedSubs(marks),
    goals,
    atmOn: !!atm,
    transit,
    history,
    failed,
    refreshing: banks.some((b) => b.refreshing),
    accountsCount: banks.reduce((n, b) => n + b.accounts.length, 0) + manual.length,
    oldestFetch: banks.map((b) => b.fetchedAt).filter((x): x is string => !!x).sort()[0] ?? null,
    otherCurrencies: [...other.entries()].sort(([a], [b]) => a.localeCompare(b)),
    isEmpty,
    today,
    days,
    totals: {
      cash,
      liquid: cash + bondsValue,
      holdings,
      holdingsCost: withCost.length ? sum(withCost, (h) => h.cost ?? 0) : null,
      holdingsGain: withCost.length ? sum(withCost, (h) => h.gain ?? 0) : null,
      bonds: bondsValue,
      invested,
      beni: beniValue,
      cards: cardsDebt,
      debts: debtsTotal,
      net,
      netWithBeni: net + beniValue,
      pension: pension.value,
      pensionContributed: pension.contributed,
      pensionGain: pension.gain,
    },
  };
}

/** Variazione del patrimonio netto rispetto a `n` giorni fa (l'ultima fotografia entro quella data). */
export function changeSince(days: Snapshot[], n: number): { delta: number; from: string } | null {
  const last = days.at(-1);
  if (!last) return null;
  const limit = new Date(`${last.date}T00:00:00Z`);
  limit.setUTCDate(limit.getUTCDate() - n);
  const iso = limit.toISOString().slice(0, 10);
  const base = days.filter((s) => s.date <= iso).at(-1);
  return base ? { delta: last.total - base.total, from: base.date } : null;
}
