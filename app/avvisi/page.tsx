import Link from "next/link";
import { cookies, headers } from "next/headers";
import { Nav } from "@/app/nav";
import { psuHeadersFrom } from "@/lib/data";
import { hasStore } from "@/lib/store";
import { loadOverview } from "@/lib/overview";
import { computeAlerts, CARD_THRESHOLD, type Alert } from "@/lib/alerts";
import { todayRome } from "@/lib/history";
import { lastCronRun, type CronRun } from "@/lib/cron";
import { listSubscriptions, pushPublicKey } from "@/lib/push";
import { PushControl } from "./push-control";
import { TelegramControl } from "./telegram-control";
import { CopyField } from "@/app/claude/copy-field";
import { AUTH_COOKIE, authRole } from "@/lib/auth";
import { requestOrigin } from "@/lib/origin";
import { telegramStatus, type TelegramStatus } from "@/lib/telegram";
import { lastSpendRun, liveToken, type SpendRun } from "@/lib/spend-alerts";

export const dynamic = "force-dynamic";

const when = (iso: string) =>
  new Intl.DateTimeFormat("it-IT", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Rome" }).format(new Date(iso));

/** Avvisi attivi, notifiche push e stato del controllo automatico giornaliero. */
export default async function AlertsPage() {
  let alerts: Alert[] = [];
  let run: CronRun | null = null;
  let devices = 0;
  let error: string | null = null;
  const h = await headers();
  const isOwner = (await authRole((await cookies()).get(AUTH_COOKIE)?.value)) === "owner";
  const token = isOwner ? await liveToken() : null;
  const [tg, spendRun]: [TelegramStatus, SpendRun | null] = await Promise.all([
    telegramStatus(requestOrigin(h)),
    lastSpendRun().catch(() => null),
  ]).catch(() => [{ configured: false, linked: false, fromEnv: false, commands: false }, null]);
  if (hasStore()) {
    try {
      const [o, r, subs] = await Promise.all([loadOverview(psuHeadersFrom(h)), lastCronRun(), listSubscriptions()]);
      alerts = computeAlerts(o, todayRome());
      run = r;
      devices = subs.length;
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
  }

  return (
    <main className="container">
      <Nav current="/avvisi" />
      <h1 className="page-title">Avvisi</h1>
      <p className="page-lead">Le cose da sistemare, calcolate sui tuoi conti. Ogni sera Saldi le ricontrolla da sola e ti avvisa di quelle nuove.</p>
      {error && <div className="notice error">{error}</div>}

      <section className="card chart-card">
        <div className="chart-title">Adesso</div>
        {alerts.length ? (
          <ul className="alerts" style={{ margin: "8px 0 0" }}>
            {alerts.map((a) => (
              <li key={a.key} className={`alert ${a.level}`}>
                <Link href={a.href}>{a.text}</Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="chart-note" style={{ marginBottom: 0 }}>Niente da sistemare.</p>
        )}
      </section>

      <section className="card chart-card">
        <div className="chart-title">Notifiche su questo dispositivo</div>
        <p className="chart-note">
          Ti avviso quando un consenso bancario sta per scadere, una carta supera l’{Math.round(CARD_THRESHOLD * 100)}% del plafond o sta per
          addebitare, si avvicina la scadenza di un debito, un buono è scaduto o un budget di categoria è all’80%. E quando c’è qualcosa di strano tra le spese: un addebito doppio, una spesa molto più alta del solito o verso qualcuno mai pagato prima, un abbonamento nuovo o più caro. Il 1° del mese arriva il report. La stessa cosa al massimo una volta a settimana.
          {devices > 0 && <> Dispositivi iscritti: {devices}.</>}
        </p>
        <PushControl publicKey={pushPublicKey()} />
      </section>

      <section className="card chart-card">
        <div className="chart-title">Spese su Telegram</div>
        <p className="chart-note">
          Ogni spesa nuova in un messaggio: quanto, dove (luogo e mappa, quando la banca lo dice), giorno e ora, online o di persona, categoria e
          quanto hai speso in quella categoria nel mese. Se fai lo stesso bonifico alla stessa persona due volte in pochi giorni (stesso importo, anche da conti diversi) arriva in più un avviso “Bonifico doppio?”. Ogni lunedì mattina arriva l’assistente del budget: quanto puoi ancora spendere al giorno per l’obiettivo, i tetti sforati o da tenere d’occhio, le spese fisse in arrivo, i tetti troppo bassi per come spendi e dove conviene tagliare (anche quando vuoi, con /assistente). Quando arriva lo stipendio ti propone quanto mettere subito da parte, dalle quote dei tuoi obiettivi (o dall’obiettivo di risparmio del Budget, o il 20%). Il 31 dicembre arriva il riepilogo dell’anno (quando vuoi, con /anno). Arrivano appena Saldi rilegge i movimenti: quando apri l’app e, con il controllo
          automatico, circa ogni 6 ore (di più le banche non permettono senza di te). Con i comandi chiedi al bot saldi, spese di oggi,
          della settimana e del mese, categorie, budget, investimenti e debiti, e tocchi un movimento per vederne tutti i dettagli.
          {spendRun && <> Ultimo invio: {when(spendRun.at)}, {spendRun.notified} {spendRun.notified === 1 ? "spesa" : "spese"}{spendRun.duplicates ? `, ${spendRun.duplicates} ${spendRun.duplicates === 1 ? "bonifico doppio" : "bonifici doppi"}` : ""}{spendRun.error ? ` (errore: ${spendRun.error})` : ""}.</>}
        </p>
        <p className="chart-note">
          Sotto ogni spesa: <strong>Etichetta</strong> (le ultime usate, o una nuova con <code>/etichetta nome</code>),{" "}
          <strong>Categoria</strong> per cambiarla (vale anche per le prossime dello stesso negozio), <strong>Anticipata</strong> se
          hai pagato per qualcuno e, al primo addebito di un abbonamento, <strong>Ricordami di disdirlo</strong> 2 giorni prima del
          rinnovo. Quando arriva il bonifico di chi ti deve dei soldi te lo dico, e il lunedì ricordo chi deve ancora restituire da più di una
          settimana. La sera: se il <a href="/previsione">saldo previsto</a> scende sotto la tua soglia entro una settimana, i giorni di fila
          senza spese (da 2 in su) e, in <a href="/categorie/etichette">modalità viaggio</a> (<code>/viaggio Lisbona 2026</code>), il conto del giorno
          e del viaggio.
        </p>
        {tg.configured ? (
          <TelegramControl linked={tg.linked} fromEnv={tg.fromEnv} isOwner={isOwner} commands={tg.commands} />
        ) : (
          <p className="chart-note" style={{ marginBottom: 0 }}>
            Per attivarle: su Telegram scrivi a <strong>@BotFather</strong>, <code>/newbot</code>, scegli un nome; copia il token in{" "}
            <code>TELEGRAM_BOT_TOKEN</code> nelle variabili d’ambiente di Vercel, rifai il deploy e torna qui per collegare la chat.
          </p>
        )}
        {tg.linked && token && (
          <details className="group" style={{ marginTop: 16 }}>
            <summary>In tempo reale con iPhone (Apple Pay)</summary>
            <p className="chart-note">
              La banca mostra le spese con qualche ora di ritardo. Con Comandi di iPhone l’avviso arriva nel momento in cui paghi con
              Apple Pay; quando poi la banca mostra la stessa spesa non te la ripeto.
            </p>
            <ol className="chart-note" style={{ paddingLeft: 16 }}>
              <li>Comandi ▸ <strong>Automazione</strong> ▸ <strong>+</strong> ▸ <strong>Transazione</strong>: scegli le carte, “Quando tocco”, <strong>Esegui immediatamente</strong>.</li>
              <li>Facoltativo, per il luogo: azione <strong>Ottieni posizione attuale</strong>, poi <strong>Ottieni dettagli delle posizioni</strong> ▸ Città.</li>
              <li>
                Azione <strong>Ottieni contenuto dell’URL</strong> con l’indirizzo qui sotto, metodo <strong>POST</strong>, intestazione{" "}
                <code>Authorization</code> = <code>Bearer</code> + spazio + token, corpo <strong>JSON</strong> con i campi <code>importo</code>{" "}
                (Importo), <code>esercente</code> (Esercente), <code>carta</code> (Carta o pass) e, se vuoi, <code>luogo</code> (Città).
              </li>
            </ol>
            <CopyField label="Indirizzo" value={`${requestOrigin(h)}/api/spese/live`} />
            <CopyField label="Token" value={`${token.slice(0, 6)}…`} copy={token} />
          </details>
        )}
      </section>

      <section className="card chart-card">
        <div className="chart-title">Controllo automatico</div>
        <p className="chart-note" style={{ marginBottom: 0 }}>
          {run ? (
            <>
              Ultimo: {when(run.at)}.{" "}
              {run.error
                ? <>Non è andato a buon fine: {run.error}</>
                : <>{run.snapshot ? "Fotografia del patrimonio salvata" : "Fotografia non salvata (qualche conto non era leggibile)"}; {run.alerts} {run.alerts === 1 ? "avviso" : "avvisi"}, {run.notified} {run.notified === 1 ? "notificato" : "notificati"}.</>}
              {run.backup && <> Backup su GitHub salvato.</>}
              {run.backupError && <> Backup su GitHub non riuscito: {run.backupError}</>}
            </>
          ) : (
            "Non ancora eseguito: parte ogni sera verso le 21."
          )}
        </p>
      </section>
    </main>
  );
}
