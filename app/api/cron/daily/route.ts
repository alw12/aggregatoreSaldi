import { catOptsOf } from "@/lib/categories";
import { NextResponse, type NextRequest } from "next/server";
import { loadOverview } from "@/lib/overview";
import { recordSnapshot, todayRome } from "@/lib/history";
import { computeAlerts } from "@/lib/alerts";
import { notifyAlerts, sendMonthlyReport } from "@/lib/push";
import { monthReport, reportMessage, reportMonths } from "@/lib/report";
import { addMonths } from "@/lib/budget";
import { periodDay, periodOf } from "@/lib/period";
import { cronFailureMessage, saveCronRun, type CronRun } from "@/lib/cron";
import { sendTelegram } from "@/lib/telegram";
import { bearerMatches } from "@/lib/token";
import { loadMovements } from "@/lib/transactions";
import { calendarFor, listDeadlines, sendDeadlineReminders } from "@/lib/deadline-store";
import { sendWeeklyCoach } from "@/lib/coach-send";
import { sendYearReview } from "@/lib/year-send";
import { sendLowBalanceAlert } from "@/lib/forecast-store";
import { sendCreditReminder } from "@/lib/credit-store";
import { sendTripEvening } from "@/lib/trip-store";
import { sendNoSpendEvening } from "@/lib/no-spend-send";
import { backupToGitHub } from "@/lib/backup";
import { kv, postgres } from "@/lib/store";
import { computeAndStoreHealth } from "@/lib/health-store";
import { sendSubReminders } from "@/lib/extras-store";
import { overviewPeriod } from "@/lib/pay-period";

export const maxDuration = 60;

/**
 * Job giornaliero (Vercel Cron, vedi vercel.json): salva la fotografia del patrimonio anche nei giorni
 * in cui non apri Saldi e manda le notifiche per gli avvisi nuovi. Vercel lo chiama con
 * `Authorization: Bearer CRON_SECRET`.
 */
export async function GET(request: NextRequest) {
  if (!(await bearerMatches(request.headers.get("authorization"), process.env.CRON_SECRET))) {
    await new Promise((r) => setTimeout(r, 1500));
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const today = todayRome();
  const run: CronRun = { at: new Date().toISOString(), snapshot: false, alerts: 0, notified: 0 };
  try {
    // Senza header PSU: la banca conta la lettura nel limite di 4 al giorno, una basta.
    // live: la fotografia del giorno va fatta con saldi letti adesso, non con l'ultima lettura salvata
    // Movimenti riletti una volta al giorno (se la cache di 6 ore è scaduta): scalano le rate e
    // aggiornano gli avvisi sul budget anche nei giorni in cui non apri Saldi
    await loadMovements({}).catch(() => null);
    const o = await loadOverview({}, { live: true });
    if (o.today) {
      await recordSnapshot(o.today);
      run.snapshot = true;
    }
    const alerts = computeAlerts(o, today);
    run.alerts = alerts.length;
    run.notified = await notifyAlerts(alerts, today);
    // Assistente del budget: se il controllo orario non l'ha già mandato stamattina (lunedì)
    if (await sendWeeklyCoach(async () => o).catch(() => false)) run.coach = true;
    // Promemoria delle scadenze (bollo, assicurazione…) su Telegram, una volta ciascuno
    run.reminders = await sendDeadlineReminders(calendarFor(o, await listDeadlines(), today), today).catch(() => 0);
    // Abbonamenti segnati "da disdire" o "da rivedere": promemoria N giorni prima del rinnovo
    run.subs = await sendSubReminders(o, today).catch(() => 0);
    // Giorni senza spese: la serie, se oggi non hai speso
    if (await sendNoSpendEvening(o).catch(() => false)) run.noSpend = true;
    // In viaggio: il conto della giornata
    if (await sendTripEvening(o.rawMoves ?? o.moves).catch(() => false)) run.trip = true;
    // Il lunedì, se il controllo orario non l'ha già fatto: chi ti deve ancora dei soldi
    await sendCreditReminder(o.rawMoves ?? o.moves).catch(() => false);
    // Saldo previsto sotto la soglia nei prossimi giorni
    if (await sendLowBalanceAlert(o).catch(() => false)) run.lowBalance = true;
    // Voto della salute finanziaria del mese dei conti, per l'andamento anche senza aprire la pagina
    run.health = await computeAndStoreHealth(o, today).then((h) => h.health.score).catch(() => null);
    // Il 31 dicembre: il riepilogo dell'anno
    run.year = await sendYearReview(o).catch(() => null);
    // Nei primi 5 giorni del mese dei conti (dal 1° o dal giorno scelto in Budget): report del mese appena finito, una volta sola
    const per = overviewPeriod(o);
    const month = addMonths(periodOf(today, per), -1);
    if (periodDay(today, per) <= 5 && reportMonths(o.moves, today, per).includes(month)) {
      const cat = catOptsOf(o);
      const report = monthReport(o.moves, month, today, cat, o.budget.goal, per);
      if (await sendMonthlyReport(month, { ...reportMessage(report), url: `/report?mese=${month}`, tag: "saldi-report" })) run.report = month;
    }
  } catch (e) {
    run.error = e instanceof Error ? e.message.slice(0, 300) : String(e);
  }
  // A parte: un backup fallito non deve far perdere il resto, né il resto bloccare il backup
  try {
    const r = kv();
    const done = r ? await backupToGitHub(r, today) : null;
    if (done) run.backup = done;
  } catch (e) {
    run.backupError = e instanceof Error ? e.message.slice(0, 300) : String(e);
  }
  // Postgres: via le chiavi scadute (già invisibili, ma occupano spazio)
  await postgres()?.purge().catch(() => 0);
  await saveCronRun(run);
  // Un errore non deve passare inosservato fino alla prossima volta che apri Avvisi
  const failure = cronFailureMessage(run);
  if (failure) await sendTelegram(failure).catch(() => false);
  return NextResponse.json(run, { status: run.error ? 500 : 200 });
}
