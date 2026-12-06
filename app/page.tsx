import Link from "next/link";
import { headers } from "next/headers";
import { after } from "next/server";
import { psuHeadersFrom } from "@/lib/data";
import { hasStore } from "@/lib/store";
import { byAssetClass } from "@/lib/portfolio";
import { recordSnapshot, todayRome } from "@/lib/history";
import { loadOverview, type Overview } from "@/lib/overview";
import { computeAlerts } from "@/lib/alerts";
import { addMonths, runway } from "@/lib/budget";
import { reportMonths } from "@/lib/report";
import { periodCfg, periodDay, periodOf } from "@/lib/period";
import { loadMovements } from "@/lib/transactions";
import { loadInflation, wealthImpact } from "@/lib/inflation";
import { monthsUntil, untilLabel } from "@/lib/pension-calc";
import { RunwayCard } from "./runway";
import { InflationCard } from "./inflation";
import { QuickEdit } from "./quick-edit";
import { Nav } from "./nav";
import { AutoRefresh } from "./auto-refresh";
import { AllocationBar, HoldingBars } from "./charts";
import { TrendChart } from "./trend-chart";
import { Gain, longDate, qty, share, years } from "./detail-format";

export const dynamic = "force-dynamic";

function fmt(amount: number, currency: string) {
  return new Intl.NumberFormat("it-IT", { style: "currency", currency, useGrouping: "always" }).format(amount);
}

function maskIban(iban?: string) {
  return iban ? `${iban.slice(0, 4)} •••• ${iban.slice(-4)}` : undefined;
}

function when(iso: string | null) {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("it-IT", {
    day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Rome",
  }).format(new Date(iso));
}

/** Un importo positivo che arrotondato verrebbe 0,00 €: meglio scrivere "< 0,01 €". */
const tiny = (n: number) => n > 0 && n < 0.005;

const shortDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("it-IT", { day: "numeric", month: "short", timeZone: "UTC" });

/** Il totale grande, con i centesimi in tono minore. */
function HeroAmount({ value }: { value: number }) {
  const parts = new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" }).formatToParts(value);
  const i = parts.findIndex((p) => p.type === "decimal");
  if (i === -1) return <>{parts.map((p) => p.value).join("")}</>;
  const head = parts.slice(0, i).map((p) => p.value).join("");
  const tail = parts.slice(i).map((p) => p.value).join("");
  return (
    <>
      {head}
      <span className="cents">{tail}</span>
    </>
  );
}

/** Un gruppo della panoramica: chiuso mostra solo nome e totale, aperto le singole voci. */
function Group({ title, meta, sum, neg, children, foot }: { title: React.ReactNode; meta: string; sum: React.ReactNode; neg?: boolean; children: React.ReactNode; foot?: React.ReactNode }) {
  return (
    <details className="card bank group">
      <summary>
        <div>
          <div className="bank-name">{title}</div>
          <div className="bank-meta">{meta}</div>
        </div>
        <div className={`bank-sum${neg ? " neg" : ""}`}>{sum}</div>
      </summary>
      {children}
      {foot && <div className="group-foot">{foot}</div>}
    </details>
  );
}

export default async function Home({ searchParams }: PageProps<"/">) {
  const sp = await searchParams;
  const actionError = typeof sp.error === "string" ? sp.error : null;

  if (!hasStore()) {
    return (
      <main className="container">
        <Nav current="/" />
        <div className="notice">
          Storage non configurato. Su Vercel aggiungi un database <strong>Upstash Redis</strong> dal Marketplace
          (Storage ▸ Upstash ▸ Redis) e collegalo al progetto: le variabili <code>KV_REST_API_URL</code> e{" "}
          <code>KV_REST_API_TOKEN</code> vengono impostate in automatico.
        </div>
      </main>
    );
  }

  // L'inflazione arriva da Eurostat (in cache 12 ore): parte insieme al resto, non rallenta la pagina
  const inflationP = loadInflation();
  let o: Overview;
  try {
    o = await loadOverview(psuHeadersFrom(await headers()));
  } catch (e) {
    return (
      <main className="container">
        <Nav current="/" />
        <div className="notice error">
          Il database non risponde: controlla le variabili Upstash del progetto su Vercel.
          <br />
          <small>{e instanceof Error ? e.message : String(e)}</small>
        </div>
      </main>
    );
  }

  const inflation = await inflationP;
  const { banks, manual: manualAccounts, holdings, portfolioError, bonds, cards, debts, pensionFunds, publicPension: pub, totals: t } = o;
  const classes = byAssetClass(holdings);
  const withCost = holdings.filter((h) => h.gain !== null);
  const multiBroker = new Set(holdings.map((h) => h.broker)).size > 1;
  const today = todayRome();
  const alerts = computeAlerts(o, today);
  const per = periodCfg(o.budget);
  const autonomy = runway(t.cash, t.cards, o.moves, today, per);
  // Nella prima settimana del mese: il report del mese appena finito
  // Il report del mese appena finito, nella prima settimana del mese dei conti
  const lastMonth = addMonths(periodOf(today, per), -1);
  const reportReady = periodDay(today, per) <= 7 && reportMonths(o.moves, today, per).includes(lastMonth);
  // La Panoramica legge i movimenti solo dalla cache (6 ore): se è scaduta la riempie dopo la risposta,
  // così alla prossima apertura ci sono i mesi di autonomia senza rallentare questa
  if (!o.moves.length && banks.length) {
    const psu = psuHeadersFrom(await headers());
    after(() => loadMovements(psu).then(() => undefined, () => undefined));
  }

  // Una fotografia al giorno per il grafico; solo se tutto è stato letto, per non registrare buchi.
  const snap = o.today;
  if (snap) after(() => recordSnapshot(snap));
  const trend = o.days.map((s) => ({ date: s.date, value: s.total }));
  // Solo i conti (banche collegate e conti manuali, in EUR): giorno per giorno e conto per conto
  const accountsTrend = o.days.map((s) => ({ date: s.date, value: s.cash }));
  const accountRows = [
    ...banks.flatMap((b) =>
      b.accounts
        .filter((a) => a.currency === "EUR" && a.amount !== null && a.amount > 0)
        .map((a) => ({ key: a.uid, label: `${b.bank}, ${a.label}`, value: a.amount ?? 0 })),
    ),
    ...manualAccounts.filter((a) => a.currency === "EUR" && a.amount > 0).map((a) => ({ key: a.id, label: a.name, value: a.amount })),
  ].sort((a, b) => b.value - a.value);
  // Per le quote del Dettaglio: quello che hai (liquidità positiva + investito), senza debiti e beni
  const owned = Math.max(0, t.cash) + t.invested;
  const bankEur = (b: (typeof banks)[number]) => b.accounts.reduce((s, a) => s + (a.currency === "EUR" ? (a.amount ?? 0) : 0), 0);
  // Le banche con più soldi in alto, quelle senza conti letti in fondo
  const sortedBanks = banks.slice().sort((a, b) => (a.accounts.length === 0 ? 1 : 0) - (b.accounts.length === 0 ? 1 : 0) || bankEur(b) - bankEur(a));
  const bondsKnown = bonds.filter((b) => b.valueSource !== "nominale");
  const bondsCapital = bondsKnown.reduce((s, b) => s + b.capital, 0);
  const bondsGain = bondsKnown.reduce((s, b) => s + b.value - b.capital, 0);
  const pct = (n: number) => new Intl.NumberFormat("it-IT", { style: "percent", maximumFractionDigits: 0 }).format(n);

  return (
    <main className="container">
      <Nav current="/" />
      <AutoRefresh pending={o.refreshing} />

      {actionError && <div className="notice error">{actionError}</div>}

      {o.isEmpty ? (
        <div className="card empty">
          <p>Collega una banca o aggiungi a mano un conto, un investimento o un buono.</p>
          <Link className="btn btn-primary" href="/connect">Collega la prima banca</Link>
        </div>
      ) : (
        <>
          <section className="hero" aria-labelledby="hero-label">
            <div id="hero-label" className="hero-label">Patrimonio netto</div>
            <div className="hero-value"><HeroAmount value={t.net} /></div>
            <div className="hero-alt">
              <span className="hero-alt-label">Sui conti</span>
              <span className="hero-alt-value">{fmt(t.cash, "EUR")}</span>
            </div>
            {t.debts > 0 && (
              <div className="hero-alt">
                <span className="hero-alt-label">Senza debiti</span>
                <span className="hero-alt-value">{fmt(t.net + t.debts, "EUR")}</span>
              </div>
            )}
            {t.pension > 0 && (
              <div className="hero-alt">
                <span className="hero-alt-label">Con il fondo pensione</span>
                <span className="hero-alt-value">{fmt(t.net + t.pension, "EUR")}</span>
              </div>
            )}
            {o.otherCurrencies.map(([cur, amt]) => (
              <div key={cur} className="hero-other">+ {fmt(amt, cur)}</div>
            ))}
            <AllocationBar
              parts={[
                { key: "cash", label: "Liquidità", value: t.cash, slot: 1 },
                { key: "etf", label: "ETF e crypto", value: t.holdings, slot: 2 },
                { key: "bfp", label: "Buoni postali", value: t.bonds, slot: 3 },
              ]}
            />
            {(cards.length > 0 || debts.length > 0) && (
              <div className="liabilities" aria-label="Già sottratti dal patrimonio netto">
                {cards.length > 0 && (
                  <Link href="/carte" className="liability">
                    <span className="liability-label">Carte da addebitare</span>
                    <span className={`liability-value${t.cards > 0 ? " neg" : ""}`}>{fmt(t.cards > 0 ? -t.cards : 0, "EUR")}</span>
                  </Link>
                )}
                {debts.length > 0 && (
                  <Link href="/debiti" className="liability">
                    <span className="liability-label">Debiti</span>
                    <span className={`liability-value${t.debts > 0 ? " neg" : ""}`}>{fmt(-t.debts, "EUR")}</span>
                  </Link>
                )}
              </div>
            )}
            <div className="hero-sub">
              {(t.cards > 0 || t.debts > 0) && <>Il patrimonio netto è già al netto di {t.cards > 0 && t.debts > 0 ? "carte e debiti" : t.cards > 0 ? "carte" : "debiti"}. </>}
              {o.accountsCount} {o.accountsCount === 1 ? "conto" : "conti"}, letti {when(o.oldestFetch)}.
            </div>
          </section>

          {alerts.length > 0 && (
            <ul className="alerts" aria-label="Da sistemare">
              {alerts.map((a) => (
                <li key={a.key} className={`alert ${a.level}`}>
                  <Link href={a.href}>{a.text}</Link>
                </li>
              ))}
            </ul>
          )}

          {reportReady && (
            <Link href={`/report?mese=${lastMonth}`} className="report-ready">
              <span>
                Il report di{" "}
                <strong>{new Date(`${lastMonth}-01T00:00:00Z`).toLocaleDateString("it-IT", { month: "long", timeZone: "UTC" })}</strong> è pronto
              </span>
              <span aria-hidden>→</span>
            </Link>
          )}

          {autonomy && <RunwayCard r={autonomy} link={<> Dettagli in <Link href="/budget">Budget</Link>.</>} />}

          {inflation && <InflationCard inf={inflation} impact={wealthImpact(inflation, t, o.days)} />}

          <section className="card chart-card">
            <div className="chart-title">Sui conti: {fmt(t.cash, "EUR")}</div>
            {accountsTrend.length >= 2 ? (
              <>
                <p className="chart-note">Somma dei saldi di tutti i conti, senza investimenti, buoni, carte e debiti, dal {shortDate(accountsTrend[0].date)}.</p>
                <TrendChart points={accountsTrend} label="Sui conti" />
              </>
            ) : (
              <p className="chart-note">Somma dei saldi di tutti i conti. Ogni giorno viene salvata: da domani qui compare la linea dell’andamento.</p>
            )}
            {accountRows.length > 1 && (
              <div className="split-sub">
                <HoldingBars caption="Conto per conto" rows={accountRows} slot={1} />
              </div>
            )}
          </section>

          <section className="card chart-card">
            <div className="chart-title">Andamento</div>
            {trend.length >= 2 ? (
              <>
                <p className="chart-note">
                  Patrimonio netto dal {shortDate(trend[0].date)}. Altri grafici in <Link href="/grafici">Grafici</Link>.
                </p>
                <TrendChart points={trend} label="Patrimonio netto" />
              </>
            ) : (
              <p className="chart-note" style={{ marginBottom: 0 }}>
                Ogni giorno viene salvato il totale: da domani qui compare la linea dell’andamento.
              </p>
            )}
          </section>

          <h2 className="section-head">Dettaglio</h2>
          <p className="chart-note">
            Dove sono i tuoi {fmt(owned, "EUR")}: liquidità {share(Math.max(0, t.cash) / (owned || 1))}, investimenti{" "}
            {share(t.invested / (owned || 1))}. La percentuale di ogni riga è la sua parte del totale; tocca una riga per i singoli conti.
          </p>

          {sortedBanks.map((b) => {
            const sums = new Map<string, number>();
            for (const a of b.accounts) if (a.amount !== null) sums.set(a.currency, (sums.get(a.currency) ?? 0) + a.amount);
            const eurSum = sums.get("EUR") ?? 0;
            const read = b.accounts.length === 0
              ? "nessun conto letto: premi Aggiorna o ricollega la banca"
              : [
                  `${b.accounts.length} ${b.accounts.length === 1 ? "conto" : "conti"}`,
                  ...(eurSum > 0 && owned > 0 ? [`${share(eurSum / owned)} del totale`] : []),
                  `letto ${when(b.fetchedAt)}`,
                ].join(" · ");
            return (
              <Group
                key={b.sessionId}
                title={
                  <>
                    {b.bank}
                    {b.expired ? <span className="badge">consenso scaduto</span> : b.daysLeft <= 14 ? <span className="badge">scade tra {b.daysLeft} gg</span> : null}
                  </>
                }
                meta={read}
                sum={sums.size ? [...sums.entries()].map(([c, v]) => <div key={c}>{fmt(v, c)}</div>) : <span className="muted-sum">—</span>}
                foot={
                  <>
                    <Link className="btn btn-ghost" href={`/banca/${b.sessionId}`}>Correggi un saldo</Link>
                    <form method="post" action="/api/eb/disconnect">
                      <input type="hidden" name="sessionId" value={b.sessionId} />
                      <button className="btn btn-ghost danger" type="submit">Scollega {b.bank}</button>
                    </form>
                  </>
                }
              >
                {b.accounts.map((a) => (
                  <div key={a.uid} className="account">
                    <div>
                      <div className="account-label">{a.label}</div>
                      {(a.iban || a.manualAt || a.staleAt) && (
                        <div className="account-iban">
                          {maskIban(a.iban)}
                          {a.manualAt && <>{a.iban ? ", " : ""}saldo manuale del {when(a.manualAt)}</>}
                          {!a.manualAt && a.staleAt && <>{a.iban ? ", " : ""}banca non raggiungibile, saldo del {when(a.staleAt)}</>}
                        </div>
                      )}
                    </div>
                    {a.amount !== null ? (
                      <div className={`amount${a.amount < 0 ? " neg" : ""}`}>{fmt(a.amount, a.currency)}</div>
                    ) : (
                      <div className="err">{a.error}</div>
                    )}
                  </div>
                ))}
              </Group>
            );
          })}

          {manualAccounts.length > 0 && (
            <Group
              title="Conti manuali"
              meta={(() => {
                const sum = manualAccounts.filter((a) => a.currency === "EUR").reduce((s, a) => s + a.amount, 0);
                return [
                  `${manualAccounts.length} ${manualAccounts.length === 1 ? "conto" : "conti"} che aggiorni tu`,
                  sum > 0 && owned > 0 ? `${share(sum / owned)} del totale` : sum === 0 ? (manualAccounts.length === 1 ? "a zero" : "tutti a zero") : null,
                ].filter(Boolean).join(" · ");
              })()}
              sum={fmt(manualAccounts.filter((a) => a.currency === "EUR").reduce((s, a) => s + a.amount, 0), "EUR")}
              foot={<Link className="btn btn-ghost" href="/conti">Gestisci conti</Link>}
            >
              {manualAccounts.map((a) => (
                <div key={a.id} className="account">
                  <div>
                    <div className="account-label">{a.name}</div>
                    <div className="account-iban">Aggiornato {when(a.updatedAt)}</div>
                  </div>
                  <div>
                    <div className={`amount${a.amount < 0 ? " neg" : ""}`} style={{ textAlign: "right" }}>{fmt(a.amount, a.currency)}</div>
                    <QuickEdit kind="manual" id={a.id} value={a.amount} />
                  </div>
                </div>
              ))}
            </Group>
          )}

          {(holdings.length > 0 || portfolioError) && (
            <Group
              title="Portafoglio"
              meta={[
                `${holdings.length} ${holdings.length === 1 ? "posizione" : "posizioni"}`,
                ...(owned > 0 && t.holdings > 0 ? [`${share(t.holdings / owned)} del totale`] : []),
                classes.length > 1 && t.holdings > 0
                  ? classes.map((c) => `${c.label} ${pct(c.value / t.holdings)}`).join(", ")
                  : "a prezzi di mercato",
              ].join(" · ")}
              sum={
                <>
                  {fmt(t.holdings, "EUR")}
                  {t.holdingsGain !== null && (
                    <div className="gain gain-pct">
                      <Gain gain={t.holdingsGain} cost={t.holdingsCost} />
                    </div>
                  )}
                </>
              }
              foot={<Link className="btn btn-ghost" href="/portfolio">Apri portafoglio</Link>}
            >
              {portfolioError && <div className="err" style={{ textAlign: "left" }}>{portfolioError}</div>}
              {t.holdingsGain !== null && t.holdingsCost ? (
                <p className="group-note">
                  Guadagno o perdita da quando hai comprato: {fmt(t.holdingsCost, "EUR")} pagati, oggi{" "}
                  {fmt(t.holdingsCost + t.holdingsGain, "EUR")}.
                  {withCost.length < holdings.length && <> Esclude {holdings.length - withCost.length === 1 ? "1 posizione" : `${holdings.length - withCost.length} posizioni`} senza prezzo di carico.</>}
                </p>
              ) : null}
              {holdings.map((h) => (
                <div key={`${h.broker}|${h.id}`} className="account">
                  <div>
                    <div className="account-label">{h.name}</div>
                    <div className="account-iban">
                      {qty(h.qty)} quote
                      {h.price !== null && <> a {fmt(h.price, "EUR")}{h.priceSource === "manuale" ? " (manuale)" : ""}</>}
                      {multiBroker && <>, {h.broker}</>}
                    </div>
                    {h.value !== null && (
                      <div className="account-iban">
                        {t.holdings > 0 && <>{share(h.value / t.holdings)} del portafoglio</>}
                        {h.gain !== null && h.cost ? <> · <Gain gain={h.gain} cost={h.cost} /></> : <> · senza prezzo di carico</>}
                      </div>
                    )}
                  </div>
                  {h.value !== null ? <div className="amount">{tiny(h.value) ? "< 0,01 €" : fmt(h.value, "EUR")}</div> : <div className="err">{h.error}</div>}
                </div>
              ))}
            </Group>
          )}

          {bonds.length > 0 && (
            <Group
              title="Buoni fruttiferi postali"
              meta={[
                `${bonds.length} ${bonds.length === 1 ? "buono" : "buoni"}`,
                ...(owned > 0 ? [`${share(t.bonds / owned)} del totale`] : []),
                "quanto incasseresti oggi, al netto",
              ].join(" · ")}
              sum={
                <>
                  {fmt(t.bonds, "EUR")}
                  {bondsCapital > 0 && (
                    <div className="gain gain-pct">
                      <Gain gain={bondsGain} cost={bondsCapital} />
                    </div>
                  )}
                </>
              }
              foot={<Link className="btn btn-ghost" href="/buoni">Gestisci buoni</Link>}
            >
              {bonds.map((b) => (
                <div key={b.id} className="account">
                  <div>
                    <div className="account-label">
                      {b.name}
                      {b.matured && <span className="badge">scaduto</span>}
                    </div>
                    <div className="account-iban">
                      {fmt(b.capital, "EUR")} sottoscritti il {longDate(b.subscribedAt)}
                      {b.valueSource === "manuale" && <>, valore del {when(b.updatedAt)}</>}
                    </div>
                    {b.valueSource !== "nominale" && (
                      <div className="account-iban">
                        Maturati <Gain gain={b.value - b.capital} cost={b.capital} /> in {years(b.yearsHeld)}
                        {b.matured ? ", scaduto: non matura più" : b.maturityYears !== null ? `, matura fino a ${b.maturityYears} anni` : ""}
                      </div>
                    )}
                    {b.valueSource !== "manuale" && (
                      <div className="account-iban estimate">
                        {b.valueSource === "stima" ? "Stima dal tasso, può essere molto diversa" : "Valore nominale, senza interessi"}: inserisci il valore di rimborso netto dall’app BancoPosta.
                      </div>
                    )}
                  </div>
                  <div>
                    <div className="amount" style={{ textAlign: "right" }}>
                      {b.valueSource === "stima" && "≈ "}{fmt(b.value, "EUR")}
                    </div>
                    <QuickEdit kind="bond" id={b.id} value={b.valueSource === "manuale" ? b.value : null}
                      summary="Inserisci valore" placeholder="es. 2.064,00"
                      extra={b.valueSource === "manuale" && b.grossRate !== null ? { action: "estimate", label: "Usa stima" } : undefined} />
                  </div>
                </div>
              ))}
            </Group>
          )}

          {(pensionFunds.length > 0 || pub) && (
            <Group
              title="Pensione"
              meta={[
                pensionFunds.length > 0 && `${pensionFunds.length} ${pensionFunds.length === 1 ? "fondo" : "fondi"}`,
                pub && `INPS ${fmt(pub.monthly, "EUR")} ${pub.gross === false ? "netti" : "lordi"} al mese ${untilLabel(monthsUntil(pub.from, today))}`,
                pensionFunds.length > 0 && "fuori dal patrimonio netto",
              ].filter(Boolean).join(" · ")}
              sum={
                pensionFunds.length > 0 ? (
                  <>
                    {fmt(t.pension, "EUR")}
                    {t.pensionGain !== null && t.pensionContributed ? (
                      <div className="gain gain-pct">
                        <Gain gain={t.pensionGain} cost={t.pensionContributed} />
                      </div>
                    ) : null}
                  </>
                ) : (
                  <span className="muted-sum">—</span>
                )
              }
              foot={<Link className="btn btn-ghost" href="/pensione">Gestisci pensione</Link>}
            >
              {pensionFunds.length > 0 && (
                <p className="group-note">
                  Soldi bloccati fino alla pensione: non sono nel patrimonio netto. Con il fondo arriveresti a {fmt(t.net + t.pension, "EUR")}.
                </p>
              )}
              {pensionFunds.map((f) => (
                <div key={f.id} className="account">
                  <div>
                    <div className="account-label">{f.name}</div>
                    <div className="account-iban">
                      {f.paid !== null && f.paid > 0 ? <>Versati {fmt(f.paid, "EUR")}, <Gain gain={f.current - f.paid} cost={f.paid} /></> : <>Aggiornato {when(f.updatedAt)}</>}
                      {f.monthly ? <> · {fmt(f.monthly, "EUR")} al mese</> : null}
                    </div>
                    {f.payments > 0 && (
                      <div className="account-iban estimate">
                        Stima con {f.payments === 1 ? "1 versamento mensile" : `${f.payments} versamenti mensili`} dopo l’ultimo aggiornamento: inserisci il valore dell’estratto conto.
                      </div>
                    )}
                  </div>
                  <div>
                    <div className="amount" style={{ textAlign: "right" }}>{f.payments > 0 && "≈ "}{fmt(f.current, "EUR")}</div>
                    <QuickEdit kind="pension" id={f.id} value={f.current} summary="Aggiorna valore" placeholder="es. 12.480,35" />
                  </div>
                </div>
              ))}
              {pub && (
                <div className="account">
                  <div>
                    <div className="account-label">Pensione pubblica stimata</div>
                    <div className="account-iban">
                      Da {new Date(`${pub.from}-01T00:00:00Z`).toLocaleDateString("it-IT", { month: "long", year: "numeric", timeZone: "UTC" })},{" "}
                      {untilLabel(monthsUntil(pub.from, today))}
                    </div>
                  </div>
                  <div className="amount">{fmt(pub.monthly, "EUR")}<span className="muted-sum"> /mese {pub.gross === false ? "netti" : "lordi"}</span></div>
                </div>
              )}
            </Group>
          )}

          {cards.length > 0 && (
            <Group
              title="Carte di credito"
              meta={t.cards > 0 ? "Speso da addebitare, già tolto dal patrimonio" : "Nulla da addebitare"}
              sum={t.cards > 0 ? fmt(-t.cards, "EUR") : fmt(0, "EUR")}
              neg={t.cards > 0}
              foot={<Link className="btn btn-ghost" href="/carte">Gestisci carte</Link>}
            >
              {cards.map((c) => (
                <div key={c.id} className="account">
                  <div>
                    <div className="account-label">{c.name}</div>
                    <div className="account-iban">
                      {c.last4 && <>•••• {c.last4}</>}
                      {c.nextCharge && <>{c.last4 ? ", " : ""}addebito il {shortDate(c.nextCharge)}</>}
                    </div>
                  </div>
                  <div>
                    <div className={`amount${c.balance > 0 ? " neg" : ""}`} style={{ textAlign: "right" }}>{fmt(c.balance > 0 ? -c.balance : 0, "EUR")}</div>
                    <QuickEdit kind="card" id={c.id} value={c.balance} placeholder="speso, es. 432,10"
                      extra={c.balance > 0 ? { action: "zero", label: "Azzera" } : undefined} />
                  </div>
                </div>
              ))}
            </Group>
          )}
        </>
      )}
    </main>
  );
}
