import "server-only";
import { catOptsOf } from "./categories";
import { kv } from "./store";
import type { Overview } from "./overview";
import type { Movement } from "./flows";
import { goalAccounts } from "./goal-store";
import { listDeadlines } from "./deadline-store";
import { forecastBalance, lowBalanceMessage, NO_FORECAST_SETTINGS, type BalanceForecast, type ForecastSettings } from "./forecast";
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
export async function loadForecast(o: Overview, today = todayRome(), override?: ForecastSettings): Promise<ForecastView> {
  const [settings, manual, slips] = await Promise.all([
    override ? Promise.resolve(override) : getForecastSettings(),
    listDeadlines().catch(() => []),
    listPayslips().catch(() => []),
  ]);
  // Il netto dell'ultimo cedolino normale, se è recente (entro 70 giorni): è lo stipendio che arriverà
  const lastSlip = sortSlips(regularSlips(slips)).at(-1);
  const salaryNet = lastSlip && lastSlip.net > 0 && lastSlip.month >= shiftMonth(today, -2) ? lastSlip.net : null;
  const account = settings.account ? (goalAccounts(o).find((a) => a.id === settings.account) ?? null) : null;
  const cat = catOptsOf(o);
  const forecast = forecastBalance({
    start: account ? account.amount : o.totals.cash,
    today,
    moves: movesFor(o, account?.name ?? null),
    cards: o.cards,
    manual,
    cat,
    threshold: settings.threshold,
    salaryNet,
  });
  return { forecast, accountName: account?.name ?? "La liquidità", accountId: account?.id ?? null, settings };
}

/**
 * Se il saldo seguito scende sotto la soglia entro WARN_DAYS giorni: un messaggio su Telegram, una volta per
 * giorno previsto (se la previsione si sposta, arriva di nuovo). Restituisce true se è partito adesso.
 */
export async function sendLowBalanceAlert(o: Overview, now = new Date()): Promise<boolean> {
  const r = kv();
  if (!r || !telegramConfigured() || !(await telegramChat())) return false;
  const today = todayRome(now);
  const { forecast, accountName, settings } = await loadForecast(o, today);
  const b = forecast.below;
  if (settings.threshold === null || !b || daysUntil(today, b.date) > WARN_DAYS || !o.moves.length) return false;
  const key = `saldi:tg:low:${b.date}`;
  if (!(await r.set(key, today, { nx: true, ex: 14 * 86_400 }))) return false;
  const site = await siteUrl();
  const buttons: Button[][] = [site ? [{ text: "Apri la previsione", url: `${site}/previsione` }] : [], [{ text: "Saldi", data: "c:saldi" }, ...BACK]].filter((x) => x.length);
  try {
    if (await sendTelegram(lowBalanceMessage(forecast, settings.threshold, accountName, today), buttons)) return true;
  } catch {
    // si riprova al prossimo controllo
  }
  await r.del(key).catch(() => undefined);
  return false;
}
