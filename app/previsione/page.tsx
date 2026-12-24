import Link from "next/link";
import { Icon, type IconName } from "@/app/icons";
import { headers } from "next/headers";
import { Nav } from "@/app/nav";
import { TrendChart } from "@/app/trend-chart";
import { CountUp } from "@/app/count-up";
import { AddFold } from "@/app/add-fold";
import { psuHeadersFrom } from "@/lib/data";
import { hasStore } from "@/lib/store";
import { loadOverview, type Overview } from "@/lib/overview";
import { goalAccounts } from "@/lib/goal-store";
import { accountHref } from "@/lib/accounts";
import { loadForecast, thresholdOf, WARN_DAYS, type ForecastView } from "@/lib/forecast-store";
import { listDeadlines } from "@/lib/deadline-store";
import { loadYearPlan, spendableOf } from "@/lib/year-store";
import type { Spendable, YearPlan } from "@/lib/year-plan";
import { todayRome } from "@/lib/history";
import { daysUntil } from "@/lib/deadlines";
import { ONE_OFF, DAILY_WINDOW, type ForecastKind } from "@/lib/forecast";

export const dynamic = "force-dynamic";

const eur = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" }).format(n);
const eur0 = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: "always" }).format(n);
const dayShort = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("it-IT", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const dayLong = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const monthLong = (ym: string) => new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("it-IT", { month: "long", year: "numeric", timeZone: "UTC" });
const ICON: Record<ForecastKind, IconName> = { stipendio: "wallet", entrata: "wallet", fissa: "repeat", risparmio: "coins", carta: "card", scadenza: "calendar" };
const HORIZON = 30;
const sumOf = (events: { amount: number; kind: ForecastKind }[], ...kinds: ForecastKind[]) => events.filter((e) => kinds.includes(e.kind)).reduce((s, e) => s + e.amount, 0);
const it = (n: number | null) => (n === null ? undefined : String(n).replace(".", ","));

/**
 * Il saldo dei prossimi 30 giorni, giorno per giorno: stipendio, spese fisse, addebiti delle carte, scadenze
 * e le spese di tutti i giorni. Con una soglia, Saldi avvisa su Telegram qualche giorno prima di scendere sotto.
 */
export default async function ForecastPage({ searchParams }: PageProps<"/previsione">) {
  const sp = await searchParams;
  const str = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  let o: Overview | null = null;
  let view: ForecastView | null = null;
  let spend: Spendable | null = null;
  let plan: YearPlan | null = null;
  let error: string | null = str("error") || null;
  const today = todayRome();
  if (hasStore()) {
    try {
      o = await loadOverview(psuHeadersFrom(await headers()));
      // ?conto=… (dalla scheda di un conto): la sua previsione, con la sua soglia, senza cambiare quella seguita
      const only = str("conto");
      view = await loadForecast(o, today, only && goalAccounts(o).some((a) => a.id === only) ? { account: only, threshold: thresholdOf(o, only) } : undefined);
      // La scheda di un conto solo mostra la sua previsione; questi due conti riguardano tutti i soldi
      if (!only) {
        spend = spendableOf(o, await listDeadlines().catch(() => []), today);
        plan = await loadYearPlan(o, today, view.settings.account ? null : view.settings.threshold);
      }
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
  }
  const f = view?.forecast;
  const threshold = view?.settings.threshold ?? null;
  const accounts = o ? goalAccounts(o) : [];
  const points = f ? [{ date: today, value: f.start }, ...f.days.map((d) => ({ date: d.date, value: d.balance }))] : [];
  const below = f?.below ?? null;

  return (
    <main className="container">
      <Nav current="/previsione" />
      <h1 className="page-title">Saldo previsto</h1>
      <p className="page-lead">
        Quanto avrai tra un mese, giorno per giorno. Con una soglia ti avviso su Telegram prima di scendere sotto.
      </p>

      {error && <div className="notice error">{error}</div>}
      {str("ok") && <div className="notice">Impostazioni salvate.</div>}
      {o?.isEmpty && (
        <div className="card empty">
          <p>Per la previsione servono i conti: collega una banca o aggiungi un conto manuale.</p>
          <Link className="btn btn-primary" href="/connect">Collega una banca</Link>
        </div>
      )}

      {f && view && !o?.isEmpty && (() => {
        // Il conto della previsione, come in un libretto: da oggi, più e meno, al saldo tra 30 giorni
        const pay = sumOf(f.events, "stipendio");
        const other = sumOf(f.events, "entrata");
        const fixed = sumOf(f.events, "fissa");
        const saved = sumOf(f.events, "risparmio");
        const billed = sumOf(f.events, "carta", "scadenza");
        const everyday = f.end - f.start - pay - other - fixed - saved - billed;
        const rows: { sign: string; label: string; sub: string; value: number; show: boolean }[] = [
          { sign: "+", label: f.salary?.amount && pay > f.salary.amount * 1.05 ? "Stipendio e mensilità in più" : "Stipendio", sub: f.salary ? `il ${f.salary.day} del mese, ${f.salary.from === "cedolino" ? "netto dell’ultimo cedolino" : "importo abituale"}` : "nessuno stipendio riconosciuto", value: pay, show: true },
          { sign: "+", label: "Altre entrate", sub: "tornano ogni mese con lo stesso importo", value: other, show: other > 0 },
          { sign: "−", label: "Spese fisse", sub: "abbonamenti, bollette, rate", value: fixed, show: fixed !== 0 },
          { sign: "−", label: "Messo da parte", sub: "va nei tuoi investimenti: resta tuo", value: saved, show: saved !== 0 },
          { sign: "−", label: "Carte e scadenze", sub: "addebiti delle carte, bollo, assicurazioni", value: billed, show: billed !== 0 },
          { sign: "−", label: "Spese di tutti i giorni", sub: `circa ${eur0(f.daily)} al giorno`, value: everyday, show: true },
        ];
        return (
        <>
          <section className="hero" aria-labelledby="fc-label">
            <span id="fc-label" className="hero-label">
              {view.accountName} tra {HORIZON} giorni
            </span>
            <div className={`hero-value${f.end < 0 ? " neg" : ""}`}>
              <CountUp value={f.end} />
            </div>
            <div className="hero-chips">
              {f.range && <span className="chip">tra {eur0(f.range.low)} e {eur0(f.range.high)}</span>}
              <span className="chip">oggi {eur0(f.start)}</span>
              {f.low.date !== today && <span className="chip">minimo {eur0(f.low.balance)} {dayShort(f.low.date)}</span>}
              {threshold !== null && <span className="chip">soglia {eur0(threshold)}</span>}
            </div>
          </section>

          {below ? (
            <div className={`notice${daysUntil(today, below.date) <= WARN_DAYS ? " error" : ""}`}>
              Sotto {eur0(threshold!)} {below.date === today ? "già oggi" : <>da {dayLong(below.date)}</>}: previsto {eur0(below.balance)}.
              {daysUntil(today, below.date) <= WARN_DAYS ? " Ti ho avvisato su Telegram." : ` L’avviso arriva su Telegram ${WARN_DAYS} giorni prima.`}
            </div>
          ) : threshold !== null ? (
            <p className="chart-note">Mai sotto {eur0(threshold)} nei prossimi {HORIZON} giorni.</p>
          ) : null}

          {spend && (
            <section id="puoi-spendere" className="card ledger fc-ledger" aria-label="Quanto puoi spendere">
              <div className="chart-title">Quanto puoi spendere {spend.payday ? "fino allo stipendio" : "nei prossimi 30 giorni"}</div>
              <div className="alloc-legend">
                {[
                  { sign: "", label: "Sui conti oggi", sub: "senza le ricariche ancora da addebitare", value: spend.cash, show: true },
                  { sign: "−", label: "Carte da addebitare", sub: "", value: -spend.cards, show: spend.cards > 0 },
                  { sign: "−", label: "Conto delle emergenze", sub: "non si tocca", value: -(spend.emergency ?? 0), show: spend.emergency !== null },
                  { sign: "−", label: "Impegni", sub: `spese fisse, rate, scadenze e messi da parte prima di ${dayShort(spend.until)}`, value: -spend.commitments, show: spend.commitments > 0 },
                  { sign: "−", label: "Spese annuali", sub: "la parte che dovrebbe già esserci", value: -spend.fund, show: spend.fund > 0 },
                ].filter((r) => r.show).map((r) => (
                  <div key={r.label} className="alloc-item">
                    <span className="ledger-sign" aria-hidden>{r.sign}</span>
                    <span className="alloc-label">{r.label}{r.sub && <span className="fc-sub">{r.sub}</span>}</span>
                    <span className="alloc-pct" />
                    <span className="alloc-value">{eur0(r.value)}</span>
                  </div>
                ))}
              </div>
              <div className="alloc-item ledger-total">
                <span className="ledger-sign" aria-hidden>=</span>
                <span className="alloc-label">Puoi spendere<span className="fc-sub">{spend.perDay !== null ? `circa ${eur0(spend.perDay)} al giorno per ${spend.days} giorni, spesa compresa` : "lo stipendio è vicino: il tanto al giorno torna dopo che è arrivato"}</span></span>
                <span className="alloc-pct" />
                <span className={`alloc-value${spend.amount < 0 ? " neg" : ""}`}><span className="total-rule">{eur0(spend.amount)}</span></span>
              </div>
              {spend.emergency === null && (
                <p className="chart-note" style={{ margin: "12px 0 0" }}>Dentro ci sono anche i soldi per le emergenze: scegli il loro conto in <Link href="/budget">Budget</Link> e li tolgo.</p>
              )}
            </section>
          )}

          <section className="card ledger fc-ledger" aria-label="Come si arriva al saldo previsto">
            <div className="chart-title">Come ci arrivo</div>
            <div className="alloc-legend">
              <div className="alloc-item">
                <span className="ledger-sign" aria-hidden />
                <span className="alloc-label">Oggi</span>
                <span className="alloc-pct" />
                <span className="alloc-value">{eur0(f.start)}</span>
              </div>
              {rows.filter((r) => r.show).map((r) => (
                <div key={r.label} className="alloc-item">
                  <span className="ledger-sign" aria-hidden>{r.sign}</span>
                  <span className="alloc-label">
                    {r.label}
                    <span className="fc-sub">{r.sub}</span>
                  </span>
                  <span className="alloc-pct" />
                  <span className={`alloc-value${r.value > 0 ? " pos" : ""}`}>{r.value > 0 ? "+" : ""}{eur0(r.value)}</span>
                </div>
              ))}
            </div>
            <div className="alloc-item ledger-total">
              <span className="ledger-sign" aria-hidden>=</span>
              <span className="alloc-label">Tra {HORIZON} giorni</span>
              <span className="alloc-pct" />
              <span className={`alloc-value${f.end < 0 ? " neg" : ""}`}><span className="total-rule">{eur0(f.end)}</span></span>
            </div>
          </section>

          <section className="card chart-card">
            <div className="chart-title">Giorno per giorno</div>
            <p className="chart-note">
              Il saldo scende un po’ ogni giorno con le spese di tutti i giorni e fa un salto quando arriva o parte qualcosa.{threshold !== null && " La linea tratteggiata è la soglia."}
            </p>
            <TrendChart points={points} label="Saldo previsto" threshold={threshold} slot={1} />
          </section>

          <section className="card chart-card">
            <div className="chart-title">Cosa entra ed esce</div>
            {f.events.length === 0 ? (
              <p className="chart-note" style={{ marginBottom: 0 }}>
                Nessuna entrata o spesa fissa prevista: il saldo scende solo con le spese di tutti i giorni.
              </p>
            ) : (
              <div className="tx-list">
                {f.days
                  .filter((d) => d.events.length)
                  .flatMap((d) =>
                    d.events.map((e, i) => (
                      <div key={`${d.date}-${i}`} className="due">
                        <span className="due-date">{dayShort(e.date)}</span>
                        <span className="rec-main">
                          <span className="tx-party">
                            <span className="inline-icon"><Icon name={ICON[e.kind]} size={14} /></span>{e.label}
                          </span>
                          <span className="rec-meta">{e.kind === "risparmio" ? "resta tuo · " : ""}saldo previsto {eur0(d.balance)}</span>
                        </span>
                        <span className={`due-amt${e.amount > 0 ? " up" : ""}`}>
                          {e.amount > 0 ? "+" : ""}
                          {eur(e.amount)}
                        </span>
                      </div>
                    )),
                  )}
              </div>
            )}
          </section>

          {plan && (
            <section id="anno" className="card ledger fc-ledger" aria-label="I prossimi 12 mesi">
              <div className="chart-title">I prossimi 12 mesi</div>
              <p className="chart-note">
                Tutta la liquidità a fine mese, con stipendi, spese fisse, rate finché durano, scadenze e spese di tutti i giorni come quelle di adesso. {plan.tight.length ? <>Mesi stretti: {plan.tight.map(monthLong).join(", ")}.</> : "Nessun mese stretto."} Più è lontano, più è una stima.
              </p>
              <div className="alloc-legend">
                {plan.months.map((m) => (
                  <div key={m.month} className="alloc-item">
                    <span className="ledger-sign" aria-hidden />
                    <span className="alloc-label">
                      <span>{monthLong(m.month)}{plan.tight.includes(m.month) && <span className="badge">stretto</span>}</span>
                      <span className="fc-sub">entrano {eur0(m.income)} · escono {eur0(m.out)}{m.saved > 0 && ` · da parte ${eur0(m.saved)}`}{m.notes.length > 0 && ` · ${m.notes.join(", ")}`}</span>
                    </span>
                    <span className="alloc-pct" />
                    <span className={`alloc-value${m.end < 0 ? " neg" : ""}`}>{eur0(m.end)}</span>
                  </div>
                ))}
              </div>
            </section>
          )}

          <details className="card fc-how">
            <summary>
              <span className="form-title">Come lo calcolo</span>
              <span className="row-chev" aria-hidden />
            </summary>
            <ul className="fc-how-list">
              <li>
                <strong>Stipendio</strong>: arriva il giorno del mese in cui arriva di solito{f.salary ? ` (il ${f.salary.day})` : ""}; se cade di sabato, domenica o in un
                festivo lo aspetto il giorno lavorativo prima. L’importo è {f.salary?.from === "cedolino" ? <>il netto dell’ultimo cedolino in <Link href="/stipendio">Stipendio</Link></> : <>quello abituale degli ultimi mesi (la mediana: un mese con tredicesima o premio non lo sposta); con i cedolini in <Link href="/stipendio">Stipendio</Link> uso il netto esatto</>}. Se l’anno scorso nello stesso mese è arrivata una mensilità in più, la aspetto di nuovo.
              </li>
              <li>
                <strong>Altre entrate</strong>: quelle uguali ogni mese, viste almeno tre volte.
              </li>
              <li>
                <strong>Spese fisse</strong>: quelle che si ripetono ogni mese, le stesse di <Link href="/abbonamenti">Abbonamenti</Link>. Quelle annuali (bollo, assicurazione)
                aggiungile in <Link href="/scadenze">Scadenze</Link> con l’importo.
              </li>
              <li>
                <strong>Messo da parte</strong>: i versamenti fissi verso broker, buoni e salvadanai. Tolgono liquidità ma restano tuoi, e non li conto come spese.
              </li>
              <li>
                <strong>Carte</strong>: l’addebito del saldo delle carte di credito, il giorno in cui parte. Quello che vedi sul conto ogni mese non lo conto una seconda volta.
              </li>
              <li>
                <strong>Spese di tutti i giorni</strong>: la media degli ultimi {DAILY_WINDOW} giorni, senza spese fisse, soldi messi da parte e spese sopra {eur0(ONE_OFF)}.
                {f.range && <> La forbice dice come finiresti con un mese leggero o pesante come le tue settimane più tranquille o più care.</>}
              </li>
            </ul>
          </details>

          {str("conto") && view.accountId === str("conto") ? (
            <p className="chart-note"><Link href={accountHref(view.accountId)}>Torna alla scheda del conto</Link> · <Link href="/previsione">Previsione che segui di solito</Link></p>
          ) : <AddFold title="Conto e soglia" open={threshold === null}>
            <form className="form-grid" method="post" action="/api/forecast">
              <label>
                Che saldo seguire
                <select name="account" defaultValue={view.accountId ?? ""}>
                  <option value="">Tutta la liquidità</option>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Avvisami se scende sotto (€)
                <input name="threshold" inputMode="decimal" placeholder="es. 300; vuoto = nessun avviso" defaultValue={it(threshold)} />
              </label>
              <button className="btn btn-primary" type="submit">Salva</button>
            </form>
            <p className="chart-note" style={{ margin: "8px 0 0" }}>
              Di solito conviene il conto dove arriva lo stipendio e da cui partono le spese. Per un conto solo contano anche i giroconti, per esempio il bonifico al
              conto deposito. La soglia di ogni altro conto si scrive nella sua scheda, da Panoramica.
            </p>
          </AddFold>}
        </>
        );
      })()}
    </main>
  );
}
