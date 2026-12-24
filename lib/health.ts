/**
 * Voto della salute finanziaria, da 1 a 10: sei componenti con un punteggio da 0 a 10 ciascuna, pesate
 * (pesi configurabili), più "cosa ti porta al prossimo punto". Logica pura (testata in health.test.ts);
 * lo storico mese per mese è in health-store.ts.
 */

export type HealthKey = "autonomia" | "risparmio" | "rata" | "tasso" | "patrimonio" | "pensione";

export type HealthInput = {
  runwayMonths: number | null; // mesi di autonomia
  monthlySpending: number | null; // spesa media al mese
  income: number | null; // entrate medie al mese
  savingsRate: number | null; // (entrate − uscite) / entrate, 0-1
  installments: number; // rate dei debiti al mese
  debtRate: number | null; // tasso medio dei debiti in % (pesato sul residuo); null se ci sono debiti senza tasso noto
  hasDebts: boolean;
  netWorth: number; // senza beni
  netWorthWithAssets: number;
  hasPension: boolean;
};

export type Weights = Record<HealthKey, number>;
export const DEFAULT_WEIGHTS: Weights = { autonomia: 25, risparmio: 20, rata: 15, tasso: 10, patrimonio: 20, pensione: 10 };

export const HEALTH_LABELS: Record<HealthKey, string> = {
  autonomia: "Mesi di autonomia",
  risparmio: "Tasso di risparmio",
  rata: "Rate sul reddito",
  tasso: "Tasso medio dei debiti",
  patrimonio: "Patrimonio netto",
  pensione: "Fondo pensione",
};

type Curve = [number, number][]; // punti (valore, voto), valori crescenti

/** Voto da 0 a 10 per interpolazione lineare tra i punti (fuori dai bordi, il voto del bordo). */
export function onCurve(curve: Curve, x: number): number {
  if (x <= curve[0][0]) return curve[0][1];
  for (let i = 1; i < curve.length; i++) {
    const [x1, y1] = curve[i];
    if (x <= x1) {
      const [x0, y0] = curve[i - 1];
      return y0 + ((x - x0) / (x1 - x0)) * (y1 - y0);
    }
  }
  return curve.at(-1)![1];
}

/** Il valore che serve per avere il voto `y` (null se la curva non ci arriva). */
export function inverseCurve(curve: Curve, y: number): number | null {
  for (let i = 1; i < curve.length; i++) {
    const [x0, y0] = curve[i - 1];
    const [x1, y1] = curve[i];
    const lo = Math.min(y0, y1);
    const hi = Math.max(y0, y1);
    if (y >= lo && y <= hi && y0 !== y1) return x0 + ((y - y0) / (y1 - y0)) * (x1 - x0);
  }
  return null;
}

// Obiettivi: 3-6 mesi di autonomia, risparmio almeno 15-20%, rate sotto il 10% (oltre il 40% è troppo),
// debiti a tassi bassi, patrimonio netto di almeno un anno di spese.
export const CURVES: Record<Exclude<HealthKey, "pensione">, Curve> = {
  autonomia: [[0, 0], [1, 3.5], [3, 8], [6, 10]], // mesi
  risparmio: [[-0.1, 0], [0, 2], [0.2, 10]], // quota delle entrate
  rata: [[0.1, 10], [0.4, 0]], // rate / entrate (decrescente)
  tasso: [[4, 10], [20, 0]], // % (decrescente)
  patrimonio: [[-6, 0], [0, 3], [12, 8], [36, 10]], // mesi di spesa
};
/** Quanto pesa il patrimonio senza beni rispetto a quello con i beni (auto, casa…). */
export const NET_WITHOUT_ASSETS = 0.7;

export type HealthPart = {
  key: HealthKey;
  label: string;
  score: number; // 0-10
  weight: number; // peso usato (0 se la componente non si può calcolare)
  value: number | null; // il numero misurato (mesi, quota, %…)
  display: string; // il numero in parole
  target: string;
  missing: boolean; // manca il dato: la componente non conta
};

export type NextStep = { key: HealthKey; text: string };
export type HealthScore = {
  score: number;
  parts: HealthPart[];
  next: NextStep[]; // ognuno basta da solo, ed è alla portata in un anno
  /** Se nessuno basta da solo: piccoli passi insieme (`enough` false = in un anno non ci si arriva, ma ci si avvicina). */
  plan: { steps: NextStep[]; enough: boolean } | null;
  nextScore: number | null;
  known: number; // componenti con il dato
};

const pct = (x: number) => `${(x * 100).toFixed(1).replace(".", ",")}%`;
const num1 = (x: number) => x.toFixed(1).replace(".", ",");
const eur = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: "always" }).format(n);

const netScore = (without: number, withA: number) => NET_WITHOUT_ASSETS * onCurve(CURVES.patrimonio, without) + (1 - NET_WITHOUT_ASSETS) * onCurve(CURVES.patrimonio, withA);

export function healthParts(i: HealthInput, w: Weights = DEFAULT_WEIGHTS): HealthPart[] {
  const spend = i.monthlySpending && i.monthlySpending > 0 ? i.monthlySpending : null;
  const debtShare = i.income && i.income > 0 ? i.installments / i.income : null;
  const netM = spend ? i.netWorth / spend : null;
  const netMA = spend ? i.netWorthWithAssets / spend : null;
  const part = (key: HealthKey, score: number | null, value: number | null, display: string, target: string): HealthPart => ({
    key,
    label: HEALTH_LABELS[key],
    score: score === null ? 0 : Math.round(score * 100) / 100,
    weight: score === null ? 0 : Math.max(0, w[key] ?? 0),
    value,
    display,
    target,
    missing: score === null,
  });
  return [
    part("autonomia", i.runwayMonths === null ? null : onCurve(CURVES.autonomia, i.runwayMonths), i.runwayMonths, i.runwayMonths === null ? "non calcolabile" : `${num1(i.runwayMonths)} mesi`, "3-6 mesi"),
    part("risparmio", i.savingsRate === null ? null : onCurve(CURVES.risparmio, i.savingsRate), i.savingsRate, i.savingsRate === null ? "non calcolabile" : pct(i.savingsRate), "almeno 15-20%"),
    part("rata", !i.hasDebts ? 10 : debtShare === null ? null : onCurve(CURVES.rata, debtShare), debtShare, !i.hasDebts ? "nessuna rata" : debtShare === null ? "non calcolabile" : pct(debtShare), "sotto il 10%"),
    part("tasso", !i.hasDebts ? 10 : i.debtRate === null ? null : onCurve(CURVES.tasso, i.debtRate), i.debtRate, !i.hasDebts ? "nessun debito" : i.debtRate === null ? "TAEG non noto" : `${num1(i.debtRate)}%`, "sotto il 4%"),
    part(
      "patrimonio",
      netM === null || netMA === null ? null : netScore(netM, netMA),
      netM,
      netM === null ? "non calcolabile" : `${eur(i.netWorth)} (${num1(netM)} mesi di spesa), con i beni ${eur(i.netWorthWithAssets)}`,
      "almeno 12 mesi di spesa",
    ),
    part("pensione", i.hasPension ? 10 : 0, i.hasPension ? 1 : 0, i.hasPension ? "c’è" : "non c’è", "averne uno"),
  ];
}

/** Da 0-10 pesato a voto 1-10. */
const toGrade = (x: number) => Math.round((1 + 0.9 * x) * 10) / 10;

export function healthScore(i: HealthInput, w: Weights = DEFAULT_WEIGHTS): HealthScore {
  const parts = healthParts(i, w);
  const total = parts.reduce((s, p) => s + p.weight, 0);
  const raw = total > 0 ? parts.reduce((s, p) => s + p.score * p.weight, 0) / total : 0;
  const score = toGrade(raw);
  const nextScore = score >= 10 ? null : Math.min(10, Math.floor(score) + 1);
  const next: NextStep[] = [];
  let plan: HealthScore["plan"] = null;
  if (nextScore !== null && total > 0) {
    // Quanto deve salire il voto di una sola componente perché il totale arrivi al punto dopo
    const rawNeeded = (nextScore - 1) / 0.9;
    for (const p of parts) {
      if (!p.weight) continue;
      const target = p.score + ((rawNeeded - raw) * total) / p.weight;
      if (target > within(p, i) + 0.0001) continue;
      const t = steps(p, target, i);
      if (t) next.push({ key: p.key, text: t });
    }
  }
  if (nextScore !== null && total > 0 && !next.length) {
    const open = parts.filter((p) => p.weight).map((p) => ({ p, best: within(p, i) })).filter((x) => x.best > x.p.score + 0.05);
    const room = open.reduce((s, x) => s + (x.best - x.p.score) * x.p.weight, 0);
    const need = ((nextScore - 1) / 0.9 - raw) * total;
    const f = room > 0 ? Math.min(1, need / room) : 0;
    const list = open.flatMap(({ p, best }) => {
      const t = steps(p, p.score + (best - p.score) * f, i);
      return t ? [{ key: p.key, text: t }] : [];
    });
    if (list.length) plan = { steps: list, enough: room >= need };
  }
  return { score, parts, next, plan, nextScore, known: parts.filter((p) => !p.missing).length };
}

/** Fin dove può arrivare una componente in un anno senza stravolgere la vita: il voto più alto alla portata. */
function within(p: HealthPart, i: HealthInput): number {
  const spend = i.monthlySpending ?? 0;
  // Quanto si può mettere via in un anno: il risparmio di oggi più il 10% delle entrate
  const rate = Math.min(1, Math.max(0, i.savingsRate ?? 0) + MORE_SAVING);
  const yearly = i.income && i.income > 0 ? i.income * rate * 12 : null;
  switch (p.key) {
    case "autonomia":
      return yearly === null || !spend || i.runwayMonths === null ? 10 : onCurve(CURVES.autonomia, i.runwayMonths + yearly / spend);
    case "patrimonio":
      return yearly === null || !spend ? 10 : netScore((i.netWorth + yearly) / spend, (i.netWorthWithAssets + yearly) / spend);
    case "risparmio":
      return i.savingsRate === null ? 10 : onCurve(CURVES.risparmio, i.savingsRate + MORE_SAVING);
    case "rata":
      return p.value === null ? 10 : onCurve(CURVES.rata, p.value * 0.75);
    case "tasso":
      return i.debtRate === null ? 10 : onCurve(CURVES.tasso, i.debtRate - 3);
    default:
      return 10;
  }
}
/** Un aumento del tasso di risparmio che si riesce a fare: 10 punti. */
const MORE_SAVING = 0.1;

/** Cosa cambiare in una componente per portarla al voto `target`. */
function steps(p: HealthPart, target: number, i: HealthInput): string | null {
  const spend = i.monthlySpending ?? 0;
  switch (p.key) {
    case "autonomia": {
      const m = inverseCurve(CURVES.autonomia, target);
      if (m === null || i.runwayMonths === null) return null;
      return `Porta l’autonomia da ${num1(i.runwayMonths)} a ${num1(m)} mesi: circa ${eur((m - i.runwayMonths) * spend)} in più sul conto.`;
    }
    case "risparmio": {
      const r = inverseCurve(CURVES.risparmio, target);
      if (r === null || i.savingsRate === null || !i.income) return null;
      return `Risparmia il ${pct(r)} delle entrate invece del ${pct(i.savingsRate)}: circa ${eur((r - i.savingsRate) * i.income)} in più al mese.`;
    }
    case "rata": {
      const r = inverseCurve(CURVES.rata, target);
      if (r === null || !i.income) return null;
      const cut = i.installments - r * i.income;
      return cut > 0 ? `Abbassa le rate di ${eur(cut)} al mese (sotto il ${pct(r)} delle entrate), per esempio con un’estinzione parziale “riduci la rata”.` : null;
    }
    case "tasso": {
      const r = inverseCurve(CURVES.tasso, target);
      if (r === null || i.debtRate === null) return null;
      return `Porta il tasso medio dei debiti dal ${num1(i.debtRate)}% al ${num1(r)}%: estingui prima il debito più caro.`;
    }
    case "patrimonio": {
      // Si cerca quanto patrimonio in più serve (sale insieme con e senza beni)
      if (!spend) return null;
      let lo = 0;
      let hi = spend * 48;
      const at = (x: number) => netScore((i.netWorth + x) / spend, (i.netWorthWithAssets + x) / spend);
      if (at(hi) < target) return null;
      for (let k = 0; k < 60; k++) {
        const mid = (lo + hi) / 2;
        if (at(mid) >= target) hi = mid;
        else lo = mid;
      }
      return `Fai crescere il patrimonio netto di circa ${eur(hi)} (risparmio, investimenti o debito restituito).`;
    }
    case "pensione":
      return p.score < 10 ? "Apri un fondo pensione: anche il solo TFR e il contributo dell’azienda contano." : null;
  }
}

/** Pesi salvati → validi (negativi o non numeri tornano ai predefiniti). */
export function cleanWeights(w?: Partial<Record<string, unknown>> | null): Weights {
  const out = { ...DEFAULT_WEIGHTS };
  for (const k of Object.keys(out) as HealthKey[]) {
    const v = w?.[k];
    if (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 100) out[k] = v;
  }
  return out;
}

export type HealthMonth = { month: string; score: number; parts: Record<HealthKey, number>; at: string };
