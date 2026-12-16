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
import { loadForecast, WARN_DAYS, type ForecastView } from "@/lib/forecast-store";
import { todayRome } from "@/lib/history";
import { daysUntil } from "@/lib/deadlines";
import { ONE_OFF, DAILY_WINDOW, type ForecastKind } from "@/lib/forecast";

export const dynamic = "force-dynamic";

const eur = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" }).format(n);
const eur0 = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: "always" }).format(n);
const dayShort = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("it-IT", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const dayLong = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const ICON: Record<ForecastKind, IconName> = { stipendio: "wallet", fissa: "repeat", carta: "card", scadenza: "calendar" };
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
  let error: string | null = str("error") || null;
  const today = todayRome();
  if (hasStore()) {
    try {
      o = await loadOverview(psuHeadersFrom(await headers()));
      view = await loadForecast(o, today);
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
      <h1 className="page-title">Previsione</h1>
      <p className="page-lead">
        Come andrà il saldo nei prossimi 30 giorni: stipendio, spese fisse, addebiti delle carte, scadenze e le spese di tutti i giorni. Con una soglia, ti avviso su Telegram
        prima di scendere sotto.
      </p>

      {error && <div className="notice error">{error}</div>}
      {str("ok") && <div className="notice">Impostazioni salvate.</div>}
      {o?.isEmpty && (
        <div className="card empty">
          <p>Per la previsione servono i conti: collega una banca o aggiungi un conto manuale.</p>
          <Link className="btn btn-primary" href="/connect">Collega una banca</Link>
        </div>
      )}

      {f && view && !o?.isEmpty && (
        <>
          <section className="hero" aria-labelledby="fc-label">
            <span id="fc-label" className="hero-label">
              {view.accountName} tra 30 giorni
            </span>
            <div className={`hero-value${f.end < 0 ? " neg" : ""}`}>
              <CountUp value={f.end} />
            </div>
            <div className="hero-chips">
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
            <p className="chart-note">Mai sotto {eur0(threshold)} nei prossimi 30 giorni.</p>
          ) : null}

          <section className="card chart-card">
            <div className="chart-title">Giorno per giorno</div>
            <p className="chart-note">
              Ogni giorno escono circa <strong>{eur0(f.daily)}</strong> di spese di tutti i giorni (la media degli ultimi {DAILY_WINDOW}, senza spese fisse e senza le
              spese sopra {eur0(ONE_OFF)}).{threshold !== null && " La linea tratteggiata è la soglia."}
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
                          <span className="rec-meta">saldo previsto {eur0(d.balance)}</span>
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
            <p className="chart-note" style={{ margin: "12px 0 0" }}>
              Lo stipendio è previsto lo stesso giorno del mese dopo l’ultimo, con lo stesso importo. Le spese fisse sono quelle in{" "}
              <Link href="/abbonamenti">Abbonamenti</Link>; aggiungi le altre in <Link href="/scadenze">Scadenze</Link> con l’importo.
            </p>
          </section>

          <AddFold title="Conto e soglia" open={threshold === null}>
            <form className="form-grid" method="post" action="/api/forecast">
              <label>
                Che saldo seguire
                <select name="account" defaultValue={view.accountId ?? ""}>
                  <option value="">Tutta la liquidità</option>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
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
              conto deposito.
            </p>
          </AddFold>
        </>
      )}
    </main>
  );
}
