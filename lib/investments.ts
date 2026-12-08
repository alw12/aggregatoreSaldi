/** Riepilogo di tutti gli investimenti (ETF, azioni, crypto, buoni): logica pura (testata in investments.test.ts). */

export type InvRow = {
  key: string;
  name: string;
  type: string; // Azioni, Crypto, Buoni postali…
  where: string; // broker o "dal 2023"
  value: number | null; // null = prezzo non disponibile
  cost: number | null; // versato; null = prezzo di carico sconosciuto
  brokers?: string[]; // dove sta (una posizione può essere su più broker)
  since?: string | null; // YYYY-MM-DD, da quando (buoni): per il rendimento annuo
};

/** Un colore fisso per tipo (--c1…--c8, 0 = grigio): lo stesso nella barra e nell'elenco. */
export const TYPE_COLOR: Record<string, number> = {
  Azioni: 1,
  "Materie prime": 2,
  "Buoni postali": 3,
  Oro: 4,
  Crypto: 5,
  Obbligazioni: 7,
  Altro: 0,
};
export const typeColor = (t: string) => TYPE_COLOR[t] ?? 0;

export type InvSummary = {
  value: number;
  cost: number | null; // solo le righe con valore e versato noti
  gain: number | null;
  partial: boolean; // qualche riga senza versato o senza prezzo: il guadagno non le comprende
  byType: { type: string; color: number; value: number }[];
};

export function summarize(rows: InvRow[]): InvSummary {
  const value = rows.reduce((s, r) => s + (r.value ?? 0), 0);
  const known = rows.filter((r) => r.value !== null && r.cost !== null);
  const cost = known.reduce((s, r) => s + r.cost!, 0);
  const types = new Map<string, number>();
  for (const r of rows) if (r.value) types.set(r.type, (types.get(r.type) ?? 0) + r.value);
  return {
    value,
    cost: known.length ? cost : null,
    gain: known.length ? known.reduce((s, r) => s + r.value!, 0) - cost : null,
    partial: known.length < rows.length,
    byType: [...types].map(([type, v]) => ({ type, color: typeColor(type), value: v })).filter((t) => t.value > 0).sort((a, b) => b.value - a.value),
  };
}

export type PerfRow = InvRow & { gain: number; pct: number };

/** Le posizioni con valore e versato noti, dalla più redditizia in percentuale. */
export function performance(rows: InvRow[]): PerfRow[] {
  return rows
    .filter((r): r is InvRow & { value: number; cost: number } => r.value !== null && r.cost !== null && r.cost > 0)
    .map((r) => ({ ...r, gain: r.value - r.cost, pct: r.value / r.cost - 1 }))
    .sort((a, b) => b.pct - a.pct);
}

export type PerfGroup = { key: string; value: number; cost: number | null; gain: number | null; pct: number | null; count: number };

/**
 * Valore e guadagno raggruppati (per tipo, per broker…). Una riga può stare in più gruppi (una posizione su due
 * broker): allora il suo peso si divide in parti uguali. Il guadagno conta solo le righe con versato noto.
 */
export function groupPerformance(rows: InvRow[], keys: (r: InvRow) => string[]): PerfGroup[] {
  const map = new Map<string, { value: number; cost: number; known: number; count: number }>();
  for (const r of rows) {
    const ks = keys(r).filter(Boolean);
    for (const k of ks) {
      const g = map.get(k) ?? { value: 0, cost: 0, known: 0, count: 0 };
      const share = 1 / ks.length;
      g.value += (r.value ?? 0) * share;
      g.count += 1;
      if (r.value !== null && r.cost !== null) {
        g.cost += r.cost * share;
        g.known += r.value * share;
      }
      map.set(k, g);
    }
  }
  return [...map]
    .map(([key, g]) => ({
      key,
      value: g.value,
      cost: g.cost > 0 ? g.cost : null,
      gain: g.cost > 0 ? g.known - g.cost : null,
      pct: g.cost > 0 ? g.known / g.cost - 1 : null,
      count: g.count,
    }))
    .sort((a, b) => b.value - a.value);
}

/** Rendimento medio annuo composto tra versato e valore, dopo `years` anni (null sotto i 3 mesi: non dice niente). */
export function annualized(value: number, cost: number, years: number): number | null {
  if (cost <= 0 || value <= 0 || years < 0.25) return null;
  return (value / cost) ** (1 / years) - 1;
}

/** Anni (con la frazione) da `since` a `today`, date YYYY-MM-DD. */
export const yearsBetween = (since: string, today: string) => (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${since}T00:00:00Z`)) / (365.25 * 86_400_000);
