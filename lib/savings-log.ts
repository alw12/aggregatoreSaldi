/**
 * Registro dei risparmi ottenuti: le azioni fatte per spendere meno ("Netflix Premium → Standard",
 * da dicembre 2026, 84 € l'anno) con il totale annuo e quanto hanno già fatto risparmiare. Logica pura
 * (testata in savings-log.test.ts); il salvataggio è in savings-log-store.ts.
 */

export type SavingAction = {
  id: string;
  action: string;
  date: string; // da quando vale (YYYY-MM-DD)
  yearly: number; // risparmio all'anno in €
  note: string | null;
  createdAt: string;
};

export type SavingRow = SavingAction & { monthly: number; realized: number };
export type SavingsSummary = {
  items: SavingRow[]; // dal più recente
  yearly: number; // tutte le azioni insieme, all'anno
  monthly: number;
  realized: number; // già risparmiato da quando valgono
  thisYear: number; // risparmiato da gennaio
};

const r2 = (n: number) => Math.round(n * 100) / 100;
const MONTH_DAYS = 30.4375;
const days = (a: string, b: string) => Math.max(0, Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000));

/** Quanto ha fatto risparmiare un'azione tra `from` e `to` (in proporzione ai giorni). */
const between = (a: SavingAction, from: string, to: string) => {
  const start = a.date > from ? a.date : from;
  return start > to ? 0 : (a.yearly / 12) * (days(start, to) / MONTH_DAYS);
};

export function savingsSummary(list: SavingAction[], today: string): SavingsSummary {
  const jan = `${today.slice(0, 4)}-01-01`;
  const items = [...list]
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))
    .map((a) => ({ ...a, monthly: r2(a.yearly / 12), realized: r2(between(a, a.date, today)) }));
  const yearly = r2(items.reduce((s, x) => s + x.yearly, 0));
  return {
    items,
    yearly,
    monthly: r2(yearly / 12),
    realized: r2(items.reduce((s, x) => s + x.realized, 0)),
    thisYear: r2(items.reduce((s, x) => s + between(x, jan, today), 0)),
  };
}

/** Azione valida (o un errore in italiano). */
export function validateSaving(a: Pick<SavingAction, "action" | "date" | "yearly">): string | null {
  if (!a.action.trim()) return "Scrivi cosa hai cambiato, es. Netflix Premium → Standard";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(a.date) || Number.isNaN(Date.parse(a.date))) return "Data non valida";
  if (!(a.yearly > 0 && a.yearly < 1_000_000)) return "Risparmio all’anno: un importo maggiore di zero";
  return null;
}
