/** Obiettivi di risparmio con traguardo e scadenza. Logica pura. */

/**
 * Da dove si legge quanto hai già: un conto (id del conto PSD2 o "m:<id>" di un conto manuale),
 * tutta la liquidità, il patrimonio netto, oppure una cifra che aggiorni tu.
 */
export type GoalLink = { kind: "account"; id: string } | { kind: "cash" } | { kind: "net" } | { kind: "manual" };

export type Goal = {
  id: string;
  name: string;
  target: number;
  deadline: string | null; // YYYY-MM
  link: GoalLink;
  saved: number; // per "manual": quanto hai messo da parte
  monthly: number | null; // quanto pensi di metterci ogni mese; se manca, il risparmio medio
  note: string | null;
  updatedAt: string;
};

export type GoalProgress = {
  current: number;
  share: number; // 0..1
  remaining: number;
  reached: boolean;
  monthsLeft: number | null; // alla scadenza (0 se è questo mese o passata)
  needed: number | null; // al mese, per arrivarci entro la scadenza
  pace: number | null; // al mese: quello indicato o il risparmio medio
  paceSource: "goal" | "average" | null;
  eta: string | null; // YYYY-MM in cui ci arrivi al ritmo `pace`
  onTrack: boolean | null; // senza scadenza o senza ritmo: null
};

const addMonths = (ym: string, n: number) => {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};
const monthsBetween = (from: string, to: string) => {
  const [fy, fm] = from.split("-").map(Number);
  const [ty, tm] = to.split("-").map(Number);
  return (ty - fy) * 12 + (tm - fm);
};

/** `current`: il valore di oggi della fonte collegata. `avgSaved`: risparmio medio al mese (null se non si sa). */
export function goalProgress(g: Goal, current: number, avgSaved: number | null, today: string): GoalProgress {
  const month = today.slice(0, 7);
  const remaining = Math.max(0, g.target - current);
  const reached = remaining <= 0.005;
  const monthsLeft = g.deadline ? Math.max(0, monthsBetween(month, g.deadline)) : null;
  // Entro la scadenza contano anche i versamenti del mese della scadenza: almeno 1 mese
  const needed = reached ? 0 : monthsLeft !== null ? remaining / Math.max(1, monthsLeft) : null;
  const pace = g.monthly && g.monthly > 0 ? g.monthly : avgSaved && avgSaved > 0 ? avgSaved : null;
  const paceSource = g.monthly && g.monthly > 0 ? "goal" : pace ? "average" : null;
  const eta = reached ? month : pace ? addMonths(month, Math.ceil(remaining / pace)) : null;
  return {
    current,
    share: g.target > 0 ? Math.min(1, Math.max(0, current / g.target)) : 0,
    remaining,
    reached,
    monthsLeft,
    needed,
    pace,
    paceSource,
    eta,
    onTrack: reached ? true : g.deadline && eta ? eta <= g.deadline : null,
  };
}
