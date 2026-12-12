/**
 * Prestiti con il contratto in mano: piano d'ammortamento alla francese rata per rata, TAN e TAEG ricavati
 * da capitale, durata e rata, costo reale con la polizza finanziata, stato a oggi e simulatore di
 * estinzione anticipata. Logica pura (testata in loan.test.ts, con il prestito Compass come caso vero).
 */

const r2 = (n: number) => Math.round(n * 100) / 100;
const pad = (n: number) => String(n).padStart(2, "0");
const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** Estinzione parziale già fatta: riduce il capitale dopo le rate scadute fino a quel giorno. */
export type Prepayment = { date: string; amount: number; mode: "rata" | "durata" };

/** I numeri del contratto (tutti dal SECCI o dal piano della finanziaria). */
export type LoanContract = {
  capital: number; // capitale finanziato (compresa l'eventuale polizza)
  months: number; // durata in rate mensili
  installment: number; // rata base: quota capitale + interessi
  collectionFee: number; // spese d'incasso per ogni rata (addebito = rata + spese)
  firstDue: string; // YYYY-MM-DD, prima rata
  dueDay?: number | null; // giorno dell'addebito (default: quello della prima rata; 31 = fine mese)
  declaredTaeg?: number | null; // TAEG scritto sul contratto, in %
  insurancePremium?: number | null; // premio della polizza finanziato nel capitale
  insuranceFee?: number | null; // di cui commissione dell'intermediario (solo informativo)
  insuranceRefundCost?: number | null; // spese trattenute sul rimborso del premio se si estingue
  prepayments?: Prepayment[];
};

// ---------- tassi ----------

/** Rata di un prestito di `pv` in `n` mesi al tasso mensile `r`. */
export function pmt(r: number, n: number, pv: number): number {
  if (n <= 0) return pv;
  if (Math.abs(r) < 1e-12) return pv / n;
  const g = Math.pow(1 + r, n);
  return (pv * r * g) / (g - 1);
}

/**
 * Tasso mensile `r` tale che la somma attualizzata dei `flows` (uno al mese, dal primo mese) valga `pv`.
 * Newton-Raphson dal 1% al mese; se non converge, bisezione tra 0 e 100% al mese.
 */
export function solveRate(pv: number, flows: number[]): number | null {
  if (pv <= 0 || !flows.length) return null;
  const total = flows.reduce((s, f) => s + f, 0);
  if (total < pv - 1e-9) return null; // si restituisce meno del prestato: tasso negativo, non ci interessa
  const npv = (r: number) => flows.reduce((s, f, i) => s + f / Math.pow(1 + r, i + 1), 0) - pv;
  const d = (r: number) => flows.reduce((s, f, i) => s - ((i + 1) * f) / Math.pow(1 + r, i + 2), 0);
  let r = 0.01;
  for (let k = 0; k < 50; k++) {
    const f = npv(r);
    const df = d(r);
    if (!Number.isFinite(f) || !Number.isFinite(df) || df === 0) break;
    const next = r - f / df;
    if (!Number.isFinite(next) || next <= -0.99) break;
    if (Math.abs(next - r) < 1e-12) return next;
    r = next;
  }
  if (Math.abs(npv(r)) < 1e-7 && r > -0.99) return r;
  let lo = 0;
  let hi = 1;
  if (npv(lo) < 0) return 0;
  for (let k = 0; k < 200; k++) {
    const mid = (lo + hi) / 2;
    if (npv(mid) > 0) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** Tasso mensile di una rata costante (la funzione RATE dei fogli di calcolo). */
export const rate = (n: number, installment: number, pv: number) => solveRate(pv, Array(n).fill(installment));

/** Da tasso mensile a TAN annuo nominale in %. */
export const tanOf = (r: number) => r * 12 * 100;
/** Da tasso mensile a tasso annuo effettivo in % (come il TAEG): (1+r)^12 − 1. */
export const annualOf = (r: number) => (Math.pow(1 + r, 12) - 1) * 100;
/** Da tasso annuo effettivo in % a mensile. */
export const monthlyOf = (annualPct: number) => Math.pow(1 + annualPct / 100, 1 / 12) - 1;

export type LoanCosts = {
  monthlyRate: number; // tasso mensile del piano
  tan: number; // %
  taegBase: number; // % sulla sola rata
  taeg: number; // % con le spese d'incasso: il costo effettivo dei flussi
  realCost: number | null; // % sui soldi ricevuti davvero (capitale − premio della polizza), con le spese
  declaredTaeg: number | null;
  /** Differenza tra TAEG calcolato e dichiarato in punti, se c'è quello dichiarato. */
  gap: number | null;
  /** Oltre mezzo punto: qualcosa nei dati (o nel contratto) non torna. */
  mismatch: boolean;
};

export const TAEG_TOLERANCE = 0.5;

export function loanCosts(c: LoanContract): LoanCosts | null {
  const r = rate(c.months, c.installment, c.capital);
  if (r === null) return null;
  const fee = c.collectionFee || 0;
  const rFees = rate(c.months, c.installment + fee, c.capital) ?? r;
  const net = c.capital - (c.insurancePremium || 0);
  const rReal = c.insurancePremium ? rate(c.months, c.installment + fee, net) : null;
  const taeg = annualOf(rFees);
  const declared = c.declaredTaeg ?? null;
  const gap = declared === null ? null : taeg - declared;
  return {
    monthlyRate: r,
    tan: tanOf(r),
    taegBase: annualOf(r),
    taeg,
    realCost: rReal === null ? null : annualOf(rReal),
    declaredTaeg: declared,
    gap,
    mismatch: gap !== null && Math.abs(gap) > TAEG_TOLERANCE,
  };
}

// ---------- piano ----------

/** Data della rata numero `k` (da 1): stesso giorno ogni mese, limitato alla fine del mese. */
export function dueDate(c: Pick<LoanContract, "firstDue" | "dueDay">, k: number): string {
  const y0 = Number(c.firstDue.slice(0, 4));
  const m0 = Number(c.firstDue.slice(5, 7)) - 1 + (k - 1);
  const y = y0 + Math.floor(m0 / 12);
  const m = (m0 % 12) + 1;
  const day = c.dueDay ?? Number(c.firstDue.slice(8, 10));
  return `${y}-${pad(m)}-${pad(Math.min(day, daysInMonth(y, m)))}`;
}

export type PlanRow = {
  n: number;
  date: string;
  installment: number; // quota capitale + interessi
  principal: number;
  interest: number;
  fee: number; // spese d'incasso
  total: number; // addebito sul conto
  balance: number; // debito residuo dopo la rata
  prepaid: number; // estinzione parziale fatta subito dopo questa rata (0 se nessuna)
};

/**
 * Piano d'ammortamento alla francese: interessi sul residuo al tasso del contratto, arrotondati al
 * centesimo come fanno le finanziarie; l'ultima rata chiude il debito. Le estinzioni parziali riducono
 * il capitale dopo le rate già scadute in quel giorno e ricalcolano la rata (`rata`) o accorciano il
 * piano (`durata`).
 */
export function amortization(c: LoanContract, extra: Prepayment[] = []): PlanRow[] {
  const r = rate(c.months, c.installment, c.capital);
  if (r === null) return [];
  const fee = c.collectionFee || 0;
  const pre = [...(c.prepayments ?? []), ...extra].filter((p) => p.amount > 0).sort((a, b) => a.date.localeCompare(b.date));
  const rows: PlanRow[] = [];
  let balance = c.capital;
  let inst = c.installment;
  // Estinzioni fatte prima della prima rata
  let pi = 0;
  const applyUntil = (date: string, k: number) => {
    let paid = 0;
    while (pi < pre.length && pre[pi].date < date && balance > 0.005) {
      const p = pre[pi++];
      const amount = Math.min(p.amount, balance);
      balance = r2(balance - amount);
      paid += amount;
      if (p.mode === "rata" && balance > 0.005) inst = r2(pmt(r, c.months - k, balance));
    }
    return paid;
  };
  applyUntil(dueDate(c, 1), 0);
  for (let k = 1; k <= c.months && balance > 0.005; k++) {
    const date = dueDate(c, k);
    const interest = r2(balance * r);
    let principal = r2(inst - interest);
    if (k === c.months || principal >= balance) principal = balance;
    const installment = r2(principal + interest);
    balance = r2(balance - principal);
    const next = k < c.months ? dueDate(c, k + 1) : "9999-12-31";
    const prepaid = applyUntil(next, k);
    rows.push({ n: k, date, installment, principal, interest, fee, total: r2(installment + fee), balance, prepaid: r2(prepaid) });
  }
  return rows;
}

export type LoanStatus = {
  paid: number; // rate scadute fino a oggi compreso
  left: number; // rate che restano
  capitalLeft: number; // capitale residuo vero (quello da restituire estinguendo oggi)
  interestLeft: number; // interessi ancora da pagare
  feesLeft: number; // spese d'incasso ancora da pagare
  installmentsLeft: number; // somma degli addebiti che restano (rata + spese)
  nextDue: string | null;
  lastDue: string | null;
  interestPaid: number;
};

/** Dove sei oggi nel piano. */
export function loanStatus(c: LoanContract, today: string, plan = amortization(c)): LoanStatus {
  const done = plan.filter((p) => p.date <= today);
  const rest = plan.filter((p) => p.date > today);
  const sum = (xs: PlanRow[], f: (p: PlanRow) => number) => r2(xs.reduce((s, p) => s + f(p), 0));
  const before = done.at(-1);
  // Estinzioni fatte dopo l'ultima rata scaduta ma entro oggi riducono già il capitale
  const capitalLeft = rest.length ? r2(rest.reduce((s, p) => s + p.principal, 0)) : 0;
  return {
    paid: done.length,
    left: rest.length,
    capitalLeft: before || rest.length ? capitalLeft : c.capital,
    interestLeft: sum(rest, (p) => p.interest),
    feesLeft: sum(rest, (p) => p.fee),
    installmentsLeft: sum(rest, (p) => p.total),
    nextDue: rest[0]?.date ?? null,
    lastDue: plan.at(-1)?.date ?? null,
    interestPaid: sum(done, (p) => p.interest),
  };
}

// ---------- estinzione anticipata ----------

/** Oltre questa cifra rimborsata in 12 mesi la finanziaria può chiedere l'indennizzo (art. 125-sexies TUB). */
export const FEE_FREE_12M = 10_000;

/**
 * Indennizzo massimo per l'estinzione anticipata (art. 125-sexies TUB): nulla se in 12 mesi si rimborsano
 * al massimo 10.000 € (o se si estingue tutto con un residuo fino a 10.000 €); altrimenti l'1% dell'importo
 * se mancano più di 12 mesi alla fine, lo 0,5% se ne mancano meno. Mai più degli interessi che restano.
 */
export function prepaymentPenalty(opts: { amount: number; repaid12m: number; monthsLeft: number; interestLeft: number; full: boolean; capitalLeft: number }): number {
  const { amount, repaid12m, monthsLeft, interestLeft, full, capitalLeft } = opts;
  if (amount <= 0) return 0;
  if (repaid12m + amount <= FEE_FREE_12M) return 0;
  if (full && capitalLeft <= FEE_FREE_12M) return 0;
  return r2(Math.min(amount * (monthsLeft > 12 ? 0.01 : 0.005), Math.max(0, interestLeft)));
}

/** Rimborso della polizza non goduta: premio pro rata dei mesi che restano (in proporzione al capitale rimborsato), meno le spese. */
export function insuranceRefund(c: LoanContract, monthsLeft: number, share: number): number {
  const premium = c.insurancePremium || 0;
  if (premium <= 0 || monthsLeft <= 0 || share <= 0) return 0;
  const gross = premium * (monthsLeft / c.months) * Math.min(1, share);
  return r2(Math.max(0, gross - (c.insuranceRefundCost || 0)));
}

export type Simulation = {
  date: string;
  amount: number; // capitale rimborsato (limitato al residuo)
  full: boolean; // estingue tutto
  capitalLeft: number; // prima
  penalty: number;
  insuranceRefund: number;
  cashOut: number; // quanto esce oggi: importo + penale
  mode: "rata" | "durata";
  newInstallment: number | null; // rata base dopo (modalità rata)
  newEnd: string | null; // ultima rata dopo
  installmentsSaved: number; // rate in meno
  interestSaved: number;
  feesSaved: number;
  netSaving: number; // interessi + spese risparmiati + rimborso polizza − penale
  annualReturn: number | null; // rendimento annuo effettivo dei soldi messi nell'estinzione, in %
};

/**
 * Cosa succede restituendo `amount` il giorno `date`, scegliendo se ridurre la rata o la durata.
 * Il rendimento è il tasso interno del confronto: oggi esce importo + penale − rimborso della polizza,
 * poi ogni mese si paga di meno (rata più bassa, o le ultime rate che spariscono).
 */
export function simulatePrepayment(c: LoanContract, amount: number, date: string, mode: "rata" | "durata"): Simulation | null {
  const plan = amortization(c);
  if (!plan.length) return null;
  const st = loanStatus(c, date, plan);
  if (st.left === 0 || st.capitalLeft <= 0) return null;
  const x = r2(Math.min(Math.max(0, amount), st.capitalLeft));
  if (x <= 0) return null;
  const full = x >= st.capitalLeft - 0.005;
  const from = new Date(`${date}T00:00:00Z`);
  from.setUTCFullYear(from.getUTCFullYear() - 1);
  const yearAgo = from.toISOString().slice(0, 10);
  const repaid12m = (c.prepayments ?? []).filter((p) => p.date > yearAgo && p.date <= date).reduce((s, p) => s + p.amount, 0);
  const penalty = prepaymentPenalty({ amount: x, repaid12m, monthsLeft: st.left, interestLeft: st.interestLeft, full, capitalLeft: st.capitalLeft });
  const refund = insuranceRefund(c, st.left, x / st.capitalLeft);
  // Il giorno dopo l'ultima rata scaduta: così entra nel piano prima della rata successiva
  const after = amortization(c, [{ date, amount: x, mode }]);
  const restBefore = plan.filter((p) => p.date > date);
  const restAfter = after.filter((p) => p.date > date);
  const sum = (xs: PlanRow[], f: (p: PlanRow) => number) => xs.reduce((s, p) => s + f(p), 0);
  const interestSaved = r2(sum(restBefore, (p) => p.interest) - sum(restAfter, (p) => p.interest));
  const feesSaved = r2(sum(restBefore, (p) => p.fee) - sum(restAfter, (p) => p.fee));
  // Flussi risparmiati mese per mese, per il rendimento
  const saved = restBefore.map((p, i) => p.total - (restAfter[i]?.total ?? 0));
  const outlay = x + penalty - refund;
  const irr = outlay > 0 ? solveRate(outlay, saved) : null;
  return {
    date,
    amount: x,
    full,
    capitalLeft: st.capitalLeft,
    penalty,
    insuranceRefund: refund,
    cashOut: r2(x + penalty),
    mode,
    newInstallment: full ? null : mode === "rata" ? (restAfter[0]?.installment ?? null) : null,
    newEnd: full ? null : (restAfter.at(-1)?.date ?? null),
    installmentsSaved: restBefore.length - restAfter.length,
    interestSaved,
    feesSaved,
    netSaving: r2(interestSaved + feesSaved + refund - penalty),
    annualReturn: irr === null ? null : annualOf(irr),
  };
}

// ---------- estinguere o investire ----------

/** Rendimenti attesi delle alternative, lordi annui in %, con l'aliquota sui guadagni. */
export type Alternative = { key: string; label: string; gross: number; tax: number; risky: boolean };

export const DEFAULT_ALTERNATIVES: Alternative[] = [
  { key: "conto", label: "Conto emergenza", gross: 2, tax: 26, risky: false },
  { key: "buoni", label: "Buoni fruttiferi postali", gross: 2.5, tax: 12.5, risky: false },
  { key: "etf", label: "ETF azionario globale (atteso, non garantito)", gross: 6, tax: 26, risky: true },
];

export type Comparison = { label: string; net: number; risky: boolean; better: boolean }[];

/** Le alternative al netto delle tasse, accanto al tasso che "rende" l'estinzione (già netto: un interesse risparmiato non si tassa). */
export function compareAlternatives(debtRate: number, alts: Alternative[] = DEFAULT_ALTERNATIVES): Comparison {
  return alts.map((a) => {
    const net = a.gross * (1 - a.tax / 100);
    return { label: a.label, net: Math.round(net * 100) / 100, risky: a.risky, better: net > debtRate };
  });
}

const pct = (n: number) => `${n.toFixed(1).replace(".", ",")}%`;

/** La frase che riassume il confronto. */
export function compareSentence(debtRate: number, cmp: Comparison): string {
  const safeBetter = cmp.filter((c) => !c.risky && c.better);
  const riskyBetter = cmp.filter((c) => c.risky && c.better);
  const head = `Ogni euro messo nell'estinzione rende ${pct(debtRate)} l'anno, garantito e senza tasse.`;
  if (safeBetter.length) return `${head} ${safeBetter[0].label} rende di più (${pct(safeBetter[0].net)} netto): conviene tenere i soldi lì.`;
  if (riskyBetter.length) return `${head} Nessuna alternativa senza rischio ci arriva; ${riskyBetter[0].label.split(" (")[0]} potrebbe (${pct(riskyBetter[0].net)} netto atteso), ma non è garantito.`;
  return `${head} Nessuna delle alternative ci arriva, nemmeno quelle a rischio: tolto il fondo d'emergenza, estinguere conviene.`;
}

/** Controllo dei dati del contratto: messaggio d'errore o null. */
export function validateContract(c: Partial<LoanContract>): string | null {
  if (!c.capital || c.capital <= 0) return "Capitale non valido";
  if (!c.months || c.months < 1 || c.months > 480 || !Number.isInteger(c.months)) return "Durata non valida (in mesi)";
  if (!c.installment || c.installment <= 0) return "Rata non valida";
  if (c.installment * c.months < c.capital) return "Con questa rata non si restituisce nemmeno il capitale: controlla i numeri";
  if (!c.firstDue || !/^\d{4}-\d{2}-\d{2}$/.test(c.firstDue)) return "Data della prima rata non valida";
  if (c.dueDay != null && (c.dueDay < 1 || c.dueDay > 31)) return "Giorno di addebito non valido";
  if (c.insurancePremium != null && (c.insurancePremium < 0 || c.insurancePremium >= c.capital)) return "Premio della polizza non valido";
  return null;
}

// ---------- vista d'insieme di un debito ----------

/** Quello che serve a pagine e connettore per un debito, con o senza i numeri del contratto. */
export type DebtFigures = {
  taeg: number | null; // % effettivo: calcolato dal contratto (con le spese) o quello inserito
  tan: number | null;
  taegBase: number | null;
  realCost: number | null;
  declaredTaeg: number | null;
  taegMismatch: boolean;
  capitalLeft: number | null; // capitale residuo vero (solo con il contratto)
  monthsLeft: number | null;
  interestLeft: number | null;
  installmentsLeft: number | null; // somma degli addebiti che restano
  paid: number | null;
  lastDue: string | null;
  source: "contratto" | "stima" | null;
};

type DebtLike = { amount: number; installment?: number | null; rate?: number | null; loan?: LoanContract | null };

/**
 * Quanto pesa un debito nel patrimonio netto: con il contratto il capitale residuo (quello che chiuderesti
 * oggi, senza gli interessi delle rate future), altrimenti l'importo scritto. Un debito saldato pesa zero.
 */
export function debtOwed(d: DebtLike, today: string): number {
  if (d.amount <= 0) return 0;
  if (!d.loan || validateContract(d.loan)) return d.amount;
  return loanStatus(d.loan, today).capitalLeft;
}

/**
 * Con il contratto: tutto dal piano d'ammortamento. Senza: mesi dal residuo diviso la rata (il residuo
 * inserito a mano è di solito la somma delle rate) e interessi stimati con il TAEG, se c'è.
 */
export function debtFigures(d: DebtLike, today: string, estimate?: (balance: number, installment: number, taeg: number) => { months: number; interest: number } | null): DebtFigures {
  if (d.loan && !validateContract(d.loan)) {
    const costs = loanCosts(d.loan);
    const st = loanStatus(d.loan, today);
    return {
      taeg: costs ? Math.round(costs.taeg * 100) / 100 : (d.rate ?? null),
      tan: costs ? Math.round(costs.tan * 100) / 100 : null,
      taegBase: costs ? Math.round(costs.taegBase * 100) / 100 : null,
      realCost: costs?.realCost != null ? Math.round(costs.realCost * 100) / 100 : null,
      declaredTaeg: costs?.declaredTaeg ?? null,
      taegMismatch: costs?.mismatch ?? false,
      capitalLeft: st.capitalLeft,
      monthsLeft: st.left,
      interestLeft: st.interestLeft,
      installmentsLeft: st.installmentsLeft,
      paid: st.paid,
      lastDue: st.lastDue,
      source: "contratto",
    };
  }
  const inst = d.installment ?? null;
  const est = inst && d.rate != null && estimate ? estimate(d.amount, inst, d.rate) : null;
  return {
    taeg: d.rate ?? null,
    tan: null,
    taegBase: null,
    realCost: null,
    declaredTaeg: null,
    taegMismatch: false,
    capitalLeft: null,
    monthsLeft: est?.months ?? (inst && d.amount > 0 ? Math.ceil(d.amount / inst - 0.001) : null),
    interestLeft: est ? Math.round(est.interest * 100) / 100 : null,
    installmentsLeft: null,
    paid: null,
    lastDue: null,
    source: inst ? "stima" : null,
  };
}
