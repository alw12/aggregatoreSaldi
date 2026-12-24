/** Scadenze: quelle inserite a mano (bollo, assicurazione…) e quelle che Saldi conosce già. Logica pura. */
import type { CategoryKey } from "./categories";
import { partyKey } from "./party";

export type Repeat = "none" | "monthly" | "yearly";

/** Scadenza inserita a mano. `date` è la prima (o l'ultima segnata come fatta): le ripetizioni si calcolano. */
export type Deadline = {
  id: string;
  name: string;
  date: string; // YYYY-MM-DD
  amount: number | null;
  repeat: Repeat;
  remindDays: number; // promemoria quanti giorni prima
  note: string | null;
  updatedAt: string;
  years?: number; // con repeat "yearly": ogni quanti anni (documenti, revisione); assente = 1
  /** Con importo e categoria è una spesa programmata: entra nella previsione di fine mese e nel budget. */
  category?: CategoryKey | null;
};

/** Documenti con la loro durata tipica: il modulo "Documento" li propone già compilati, si possono cambiare. */
export const DOCUMENTS = [
  { key: "ci", name: "Carta d'identità", years: 10 },
  { key: "patente", name: "Patente", years: 10 },
  { key: "passaporto", name: "Passaporto", years: 10 },
  { key: "tessera", name: "Tessera sanitaria", years: 6 },
  { key: "revisione", name: "Revisione auto", years: 2 },
] as const;
export const DOCUMENT_REMIND_DAYS = 90;

export const MAX_REMIND_DAYS = 180;

export const stepMonths = (d: Pick<Deadline, "repeat" | "years">) => (d.repeat === "monthly" ? 1 : 12 * (d.years ?? 1));

export function repeatLabel(repeat: Repeat, years = 1, every = 1): string {
  if (repeat === "monthly" && every > 1) return `ogni ${every} mesi`;
  if (repeat === "none") return "una volta";
  if (repeat === "monthly") return "ogni mese";
  return years > 1 ? `ogni ${years} anni` : "ogni anno";
}

export type DeadlineSource = "manuale" | "carta" | "debito" | "ricorrente" | "buono" | "rata" | "risparmio";

/** Una voce del calendario. */
export type DueItem = {
  key: string; // stabile per la stessa scadenza in quella data: un promemoria solo
  id: string | null; // della scadenza manuale, per modificarla: solo sulla prossima, non sulle ripetizioni dopo
  name: string;
  date: string;
  amount: number | null;
  source: DeadlineSource;
  href: string;
  remindDays: number;
  repeat: Repeat;
  years?: number;
  /** L'importo cambia ogni volta: è una stima. */
  estimated?: true;
  /** Una ripetizione dopo la prossima: si vede e conta nei totali, ma niente promemoria. */
  later?: true;
  /** Per le spese fisse che non partono ogni mese: ogni quanti mesi. */
  every?: number;
};

/** I soldi messi da parte escono dal conto ma non sono una spesa. */
export const isSaving = (i: Pick<DueItem, "source">) => i.source === "risparmio";

const pad = (n: number) => String(n).padStart(2, "0");
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** La stessa data `n` mesi dopo; se il mese è più corto, il suo ultimo giorno. */
export function addMonthsKeepDay(iso: string, n: number, day = Number(iso.slice(8, 10))): string {
  const [y, m] = iso.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1 + n, 1));
  const yy = t.getUTCFullYear();
  const mm = t.getUTCMonth() + 1;
  return `${yy}-${pad(mm)}-${pad(Math.min(day, lastDay(yy, mm)))}`;
}

/** Prima occorrenza da `today` in poi; per una scadenza singola, la sua data (anche se passata). */
export function nextOccurrence(d: Pick<Deadline, "date" | "repeat" | "years">, today: string): string {
  if (d.repeat === "none" || d.date >= today) return d.date;
  const step = stepMonths(d);
  const day = Number(d.date.slice(8, 10));
  let n = step;
  while (addMonthsKeepDay(d.date, n, day) < today) n += step;
  return addMonthsKeepDay(d.date, n, day);
}

/** La data da salvare quando la segni come fatta: la ripetizione dopo quella attuale. */
export function afterDone(d: Pick<Deadline, "date" | "repeat" | "years">, today: string): string | null {
  if (d.repeat === "none") return null;
  const current = nextOccurrence(d, today);
  return addMonthsKeepDay(current, stepMonths(d), Number(d.date.slice(8, 10)));
}

export const daysUntil = (today: string, date: string) => Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);

export type AutoInputs = {
  cards: { id: string; name: string; balance: number; nextCharge: string | null }[];
  debts: { id: string; name: string; amount: number; dueDate: string | null }[];
  recurring: { key: string; party: string; amount: number; next: string; last?: string; category?: CategoryKey; every?: number; estimated?: true; /** Quante volte ancora, per le rate. */ times?: number }[];
  /** Messi da parte ogni mese: piano di accumulo, bonifico al conto deposito. */
  saving?: { key: string; party: string; amount: number; next: string; last?: string }[];
  bonds: { id: string; name: string; subscribedAt: string; maturityYears: number | null; matured: boolean }[];
};

/** Le date da `next` in poi, ogni `step` mesi, fino a `until`. Quelle prima di `today` si saltano. */
function occurrences(next: string, step: number, today: string, until: string, day = Number(next.slice(8, 10)), times = Infinity): string[] {
  const out: string[] = [];
  for (let k = 0; k < times; k++) {
    const date = k ? addMonthsKeepDay(next, k * step, day) : next;
    if (date > until) break;
    if (date >= today) out.push(date);
  }
  return out;
}

/** Il giorno del mese dell'addebito: se il prossimo cade in un mese corto, quello dell'ultimo (31 gennaio, 28 febbraio, 31 marzo). */
const chargeDay = (r: { next: string; last?: string }) => {
  const day = Number(r.next.slice(8, 10));
  const [y, m] = r.next.split("-").map(Number);
  return r.last && day === lastDay(y, m) ? Math.max(day, Number(r.last.slice(8, 10))) : day;
};

/**
 * Il calendario da oggi a `horizon` giorni: le manuali (anche quelle singole già passate, finché non le togli) e quelle automatiche.
 * Una manuale con un preavviso più lungo dell'orizzonte (es. passaporto, 90+ giorni) entra prima: così parte anche il promemoria.
 */
export function buildCalendar(manual: Deadline[], auto: AutoInputs, today: string, horizon = 90, displayParty: (p: string) => string = (p) => p): DueItem[] {
  const inRange = (date: string) => daysUntil(today, date) <= horizon;
  const until = new Date(Date.parse(`${today}T00:00:00Z`) + horizon * 86_400_000).toISOString().slice(0, 10);
  const out: DueItem[] = [];
  for (const d of manual) {
    const date = nextOccurrence(d, today);
    if (daysUntil(today, date) > Math.max(horizon, d.remindDays)) continue;
    out.push({ key: `m:${d.id}:${date}`, id: d.id, name: d.name, date, amount: d.amount, source: "manuale", href: "/scadenze", remindDays: d.remindDays, repeat: d.repeat, years: d.years });
    if (d.repeat === "none") continue;
    for (const later of occurrences(date, stepMonths(d), today, until, Number(d.date.slice(8, 10))).slice(1))
      out.push({ key: `m:${d.id}:${later}`, id: null, name: d.name, date: later, amount: d.amount, source: "manuale", href: "/scadenze", remindDays: d.remindDays, repeat: d.repeat, years: d.years, later: true });
  }
  for (const c of auto.cards) {
    if (!c.nextCharge || c.balance <= 0 || c.nextCharge < today || !inRange(c.nextCharge)) continue;
    out.push({ key: `c:${c.id}:${c.nextCharge}`, id: null, name: `Addebito carta ${c.name}`, date: c.nextCharge, amount: c.balance, source: "carta", href: "/carte", remindDays: 3, repeat: "monthly" });
  }
  for (const d of auto.debts) {
    if (!d.dueDate || d.amount <= 0 || !inRange(d.dueDate)) continue;
    out.push({ key: `d:${d.id}:${d.dueDate}`, id: null, name: d.name, date: d.dueDate, amount: d.amount, source: "debito", href: "/debiti", remindDays: 7, repeat: "none" });
  }
  // Una spesa fissa già scritta a mano tra le scadenze non compare due volte
  const written = new Set(manual.filter((d) => d.repeat !== "none").map((d) => partyKey(d.name)));
  for (const r of auto.recurring) {
    if (written.has(partyKey(r.party))) continue;
    const rate = r.category === "rate";
    for (const date of occurrences(r.next, r.every ?? 1, today, until, chargeDay(r), r.times)) out.push({
      key: `r:${r.key}:${date}`, id: null, name: displayParty(r.party), date, amount: r.amount, source: rate ? "rata" : "ricorrente", href: rate ? "/debiti" : "/abbonamenti", remindDays: 0,
      repeat: r.every === 12 ? "yearly" : "monthly", ...(r.every && r.every !== 12 ? { every: r.every } : {}), ...(r.estimated ? { estimated: true as const } : {}),
    });
  }
  for (const r of auto.saving ?? []) {
    for (const date of occurrences(r.next, 1, today, until, chargeDay(r)))
      out.push({ key: `s:${r.key}:${date}`, id: null, name: `Messo da parte: ${displayParty(r.party)}`, date, amount: r.amount, source: "risparmio", href: "/budget", remindDays: 0, repeat: "monthly" });
  }
  for (const b of auto.bonds) {
    if (!b.maturityYears || b.matured) continue;
    const date = addMonthsKeepDay(b.subscribedAt, b.maturityYears * 12);
    if (date < today || !inRange(date)) continue;
    out.push({ key: `b:${b.id}:${date}`, id: null, name: `Scade il buono ${b.name}`, date, amount: null, source: "buono", href: "/buoni", remindDays: 30, repeat: "none" });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
}

/**
 * Promemoria da mandare oggi: scadenze manuali e buoni entro i giorni di preavviso, non ancora mandati.
 * Carte e debiti hanno già i loro avvisi; le spese ricorrenti non ne hanno bisogno.
 */
export function dueReminders(items: DueItem[], today: string, sent: Record<string, string>): DueItem[] {
  return items.filter((i) => {
    if (i.later || (i.source !== "manuale" && i.source !== "buono")) return false;
    const left = daysUntil(today, i.date);
    return left >= 0 && left <= i.remindDays && !sent[i.key];
  });
}

const eur = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" }).format(n);
const esc = (s: string) => s.replace(/[<>&]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" })[c]!);
const when = (today: string, date: string) => {
  const left = daysUntil(today, date);
  const day = new Date(`${date}T00:00:00Z`).toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
  return left === 0 ? `oggi, ${day}` : left === 1 ? `domani, ${day}` : `tra ${left} giorni, ${day}`;
};

/** Messaggio Telegram (HTML) con i promemoria. */
export function reminderMessage(items: DueItem[], today: string): string {
  const lines = items.map((i) => `• <b>${esc(i.name)}</b>${i.amount !== null ? `, ${eur(i.amount)}` : ""}: ${when(today, i.date)}`);
  return `<b>${items.length === 1 ? "Scadenza in arrivo" : "Scadenze in arrivo"}</b>\n${lines.join("\n")}`;
}
