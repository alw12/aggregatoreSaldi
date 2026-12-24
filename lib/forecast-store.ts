import "server-only";
import { cache } from "react";
import { catOptsOf } from "./categories";
import { kv } from "./store";
import type { Overview } from "./overview";
import type { Movement } from "./flows";
import { goalAccounts } from "./goal-store";
import { installmentsLeft, listDeadlines } from "./deadline-store";
import { accountHref, shortName, suggestTransfers, transferText, type Transfer } from "./accounts";
import { chargesOn, forecastBalance, lowBalanceMessage, NO_FORECAST_SETTINGS, type BalanceForecast, type ForecastSettings } from "./forecast";
import { todayRome } from "./history";
import { daysUntil } from "./deadlines";
import { sendTelegram, siteUrl, telegramChat, telegramConfigured } from "./telegram";
import { BACK, type Button } from "./bot-commands";
import { listPayslips } from "./payslip-store";
import { regularSlips, sortSlips } from "./payslip";

const shiftMonth = (iso: string, n: number) => {
  const d = new Date(`${iso.slice(0, 7)}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 7);
};

const KEY = "saldi:forecast";
/** Si avvisa quando il conto scende sotto la soglia entro questi giorni. */
export const WARN_DAYS = 7;

export async function getForecastSettings(): Promise<ForecastSettings> {
  const s = await kv()?.get<ForecastSettings>(KEY).catch(() => null);
  return s ? { account: s.account ?? null, threshold: s.threshold ?? null } : NO_FORECAST_SETTINGS;
}

export async function saveForecastSettings(s: ForecastSettings): Promise<void> {
  const r = kv();
  if (!r) throw new Error("Storage non configurato");
  await r.set(KEY, s);
}

export type ForecastView = { forecast: BalanceForecast; accountName: string; accountId: string | null; settings: ForecastSettings };

/**
 * I movimenti che spostano il saldo seguito. Per un conto solo valgono anche i giroconti (il bonifico al
 * conto deposito toglie soldi da qui) e i soldi messi da parte; per tutta la liquidità i giroconti no.
 */
function movesFor(o: Overview, accountName: string | null): Movement[] {
  // Il saldo segue i soldi veri: spese per intero e restituzioni comprese
  const moves = o.rawMoves ?? o.moves;
  // Messo da parte su un tuo conto collegato: per la liquidità è un giroconto
  // (i soldi messi da parte restano "invest": la previsione li toglie dal saldo ma li tiene separati dalle spese)
  if (!accountName) return moves.filter((m) => m.kind !== "internal" && !m.toOwn);
  return moves.filter((m) => m.account === accountName).map((m) => (m.kind === "internal" ? { ...m, kind: m.amount < 0 ? ("invest" as const) : ("in" as const) } : m));
}

/** La previsione con le impostazioni salvate (o `override`). Se il conto scelto non c'è più si segue tutta la liquidità. */
export async function loadForecast(o: Overview, today = todayRome(), override?: ForecastSettings, horizon?: number): Promise<ForecastView> {
  const [settings, manual, slips] = await Promise.all([override ? Promise.resolve(override) : getForecastSettings(), deadlines(), payslips()]);
  // Il netto dell'ultimo cedolino normale, se è recente (entro 70 giorni): è lo stipendio che arriverà
  const lastSlip = sortSlips(regularSlips(slips)).at(-1);
  const salaryNet = lastSlip && lastSlip.net > 0 && lastSlip.month >= shiftMonth(today, -2) ? lastSlip.net : null;
  const account = settings.account ? (goalAccounts(o).find((a) => a.id === settings.account) ?? null) : null;
  const cat = catOptsOf(o);
  // Su un conto solo pesano le carte e le scadenze che partono da lì
  const charges = account ? chargesOn(account.name, o.rawMoves ?? o.moves, o.cards, manual, today) : { cards: o.cards, manual };
  const forecast = forecastBalance({
    start: account ? account.amount : o.totals.cash,
    today,
    moves: movesFor(o, account?.name ?? null),
    ...charges,
    cat,
    threshold: settings.threshold,
    salaryNet,
    horizon,
    limits: o.debts.flatMap((d) => (d.installment && d.amount > 0 ? [{ amount: d.installment, times: installmentsLeft(d, today) }] : [])),
  });
  return { forecast, accountName: account?.label ?? "La liquidità", accountId: account?.id ?? null, settings };
}

// Con una soglia per conto la previsione si calcola più volte nella stessa richiesta: queste due letture una sola
const deadlines = cache(() => listDeadlines().catch(() => []));
const payslips = cache(() => listPayslips().catch(() => []));

/** La soglia di un conto, scritta nella sua scheda. */
export function thresholdOf(o: Pick<Overview, "banks" | "prefs">, id: string): number | null {
  if (id.startsWith("m:")) return o.prefs?.[id]?.threshold ?? null;
  return o.banks.flatMap((b) => b.accounts).find((a) => a.uid === id)?.threshold ?? null;
}

/** I giroconti che eviterebbero di scendere sotto la soglia di un conto nei prossimi 30 giorni. */
export async function loadTransfers(o: Overview, today = todayRome()): Promise<Transfer[]> {
  const accounts = goalAccounts(o);
  // Senza soglie non c'è niente da proteggere; senza movimenti (cache scaduta) la previsione non vale
  if (!o.moves.length || !accounts.some((a) => thresholdOf(o, a.id) !== null)) return [];
  const short = new Map(o.banks.flatMap((b) => b.accounts.map((a) => [a.uid, shortName(b.bank, a, b.accounts.length)] as const)));
  const outlooks = await Promise.all(
    accounts.map(async (a) => {
      const threshold = thresholdOf(o, a.id);
      const { forecast: f } = await loadForecast(o, today, { account: a.id, threshold });
      return { id: a.id, name: short.get(a.id) ?? a.label, amount: a.amount, low: f.low.balance, threshold, below: f.below?.date ?? null, canSend: !a.id.startsWith("m:") };
    }),
  );
  return suggestTransfers(outlooks, today);
}

/**
 * Se un saldo seguito scende sotto la sua soglia entro WARN_DAYS giorni: un messaggio su Telegram, una volta per
 * conto e giorno previsto (se la previsione si sposta, arriva di nuovo). Si seguono il conto scelto in Previsione e
 * ogni conto con una soglia sua, che vince su quella di Previsione. Restituisce true se è partito qualcosa.
 */
export async function sendLowBalanceAlert(o: Overview, now = new Date()): Promise<boolean> {
  const r = kv();
  if (!r || !telegramConfigured() || !(await telegramChat()) || !o.moves.length) return false;
  const today = todayRome(now);
  const general = await getForecastSettings();
  const own = goalAccounts(o).flatMap((a) => {
    const threshold = thresholdOf(o, a.id);
    return threshold === null ? [] : [{ account: a.id, threshold }];
  });
  const watched: ForecastSettings[] = [...(general.threshold !== null && !own.some((x) => x.account === general.account) ? [general] : []), ...own];
  if (!watched.length) return false;
  const transfers = own.length ? await loadTransfers(o, today).catch(() => []) : [];
  const site = await siteUrl();
  let sent = false;
  for (const settings of watched) {
    const { forecast, accountName, accountId } = await loadForecast(o, today, settings);
    const b = forecast.below;
    if (settings.threshold === null || !b || daysUntil(today, b.date) > WARN_DAYS) continue;
    const key = `saldi:tg:low:${settings === general ? "" : `${accountId}:`}${b.date}`;
    if (!(await r.set(key, today, { nx: true, ex: 14 * 86_400 }))) continue;
    const page = settings === general || !accountId ? "/previsione" : accountHref(accountId);
    const buttons: Button[][] = [site ? [{ text: settings === general ? "Apri la previsione" : "Apri il conto", url: `${site}${page}` }] : [], [{ text: "Saldi", data: "c:saldi" }, ...BACK]].filter((x) => x.length);
    const tip = transfers.find((t) => t.to === accountId);
    const ok = await sendTelegram(lowBalanceMessage(forecast, settings.threshold, accountName, today, tip && transferText(tip, today)), buttons).catch(() => false);
    if (ok) sent = true;
    // Non partito: si riprova al prossimo controllo
    else await r.del(key).catch(() => undefined);
  }
  return sent;
}
