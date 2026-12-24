import Link from "next/link";
import { headers } from "next/headers";
import { after } from "next/server";
import { psuHeadersFrom } from "@/lib/data";
import { hasStore } from "@/lib/store";
import { byAssetClass } from "@/lib/portfolio";
import { loadIntraday, recordSnapshot, todayRome } from "@/lib/history";
import { changeSince, loadOverview, type Overview } from "@/lib/overview";
import { computeAlerts } from "@/lib/alerts";
import { addMonths, forecastMonth } from "@/lib/budget";
import { daysUntil } from "@/lib/deadlines";
import { listDeadlines } from "@/lib/deadline-store";
import { spendableOf } from "@/lib/year-store";
import { plannedInPeriod } from "@/lib/planned";
import { getWeights, healthInput } from "@/lib/health-store";
import { healthScore } from "@/lib/health";
import { overviewRunway } from "@/lib/runway-funds";
import { reportMonths } from "@/lib/report";
import { periodDay, periodOf } from "@/lib/period";
import { loadMovements } from "@/lib/transactions";
import { nextInstallment, nextSalary, type NextPay } from "@/lib/next-pay";
import { getCarSettings } from "@/lib/car-store";
import { guessCarLoan } from "@/lib/car";
import { loadInflation, wealthImpact } from "@/lib/inflation";
import { monthsUntil, untilLabel } from "@/lib/pension-calc";
import { runwayState } from "./runway";
import { InflationCard, inflationState } from "./inflation";
import { Delta } from "./delta";
import { accountHref, accountSeries, movementLabels, orderBanks, prefKey, seriesChange, transferText } from "@/lib/accounts";
import { loadTransfers, WARN_DAYS } from "@/lib/forecast-store";
import { Icon, IconBubble, type IconName, type Tone } from "./icons";
import { Spark } from "./spark";
import { CountUp } from "./count-up";
import { displayParty } from "@/lib/party";
import { CATEGORIES, categorize } from "@/lib/categories";
import { TxAvatar, avatarColor } from "./avatar";
import { QuickEdit } from "./quick-edit";
import { Nav } from "./nav";
import { AutoRefresh } from "./auto-refresh";
import { AllocationBar, BONDS_TAG, HoldingBars } from "./charts";
import { TrendChart } from "./trend-chart";
import { Gain, longDate, qty, share, years } from "./detail-format";
import { overviewPeriod } from "@/lib/pay-period";

export const dynamic = "force-dynamic";

// La Panoramica si ricarica da sola ogni minuto mentre è aperta (le banche si rileggono al massimo ogni 5 minuti)
const EVERY_MS = 60_000;
const LAST_MOVES = 5;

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

/** "oggi", "domani", "tra 10 giorni"; in ritardo se la data è passata. */
const inDays = (d: number) => (d === 0 ? "oggi" : d === 1 ? "domani" : d > 1 ? `tra ${d} giorni` : `in ritardo di ${-d} ${d === -1 ? "giorno" : "giorni"}`);
/** "gio 24 dic" */
const weekDay = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("it-IT", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const shortDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("it-IT", { day: "numeric", month: "short", timeZone: "UTC" });

/** Azioni rapide sotto il totale. */
const QUICK: { href: string; label: string; icon: IconName }[] = [
  { href: "/movimenti", label: "Movimenti", icon: "list" },
  { href: "/previsione", label: "Previsione", icon: "chart" },
  { href: "/report", label: "Report", icon: "report" },
  { href: "/scadenze", label: "Scadenze", icon: "calendar" },
];

/** Una riga apribile della Panoramica: chiusa mostra nome e totale, aperta le singole voci. Sta dentro un riquadro `.groups`. */
function Group({ title, meta, sum, neg, icon, children, foot }: { title: React.ReactNode; meta: React.ReactNode; sum: React.ReactNode; neg?: boolean; icon?: [IconName, Tone]; children: React.ReactNode; foot?: React.ReactNode }) {
  return (
    <details className="group">
      <summary>
        {icon && <IconBubble name={icon[0]} tone={icon[1]} />}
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

/** Quanto è cambiato il saldo di un conto in una settimana; niente se è fermo o lo storico è corto. */
function WeekChange({ c }: { c: { delta: number } | null }) {
  if (!c || Math.abs(c.delta) < 0.005) return null;
  return (
    <div className="acct-week">
      <span className="money">{c.delta > 0 ? "+" : "−"}{fmt(Math.abs(c.delta), "EUR")}</span> in 7 giorni
    </div>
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
          Storage non configurato. Su Vercel aggiungi un database <strong>Neon Postgres</strong> dal Marketplace
          (Storage ▸ Neon) e collegalo al progetto: la variabile <code>DATABASE_URL</code> viene impostata in automatico.
        </div>
      </main>
    );
  }

  // L'inflazione arriva da Eurostat (in cache 12 ore): parte insieme al resto, non rallenta la pagina
  const inflationP = loadInflation();
  // I punti della giornata (uno ogni 5 minuti mentre l'app è aperta): la scheda "Oggi" del grafico
  const intradayP = loadIntraday(24).catch(() => []);
  const deadlinesP = listDeadlines().catch(() => []);
  const weightsP = getWeights().catch(() => undefined);
  const carP = getCarSettings().catch(() => null);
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

  const [inflation, intraday, deadlines, weights, carSettings] = await Promise.all([inflationP, intradayP, deadlinesP, weightsP, carP]);
  const { banks, manual: manualAccounts, holdings, portfolioError, bonds, cards, debts, pensionFunds, publicPension: pub, totals: t } = o;
  const classes = byAssetClass(holdings);
  const withCost = holdings.filter((h) => h.gain !== null);
  const multiBroker = new Set(holdings.map((h) => h.broker)).size > 1;
  const today = todayRome();
  const alerts = computeAlerts(o, today);
  const per = overviewPeriod(o);
  const autonomy = overviewRunway(o, today, per);
  // Come finisce il mese dei conti, se ci sono abbastanza mesi interi di movimenti
  const forecast = o.moves.length ? forecastMonth(o.moves, today, per, plannedInPeriod(deadlines, today, per)) : null;
  const lastMoves = (o.rawMoves ?? o.moves).slice(0, LAST_MOVES);
  // Le stesse regole della pagina Movimenti, per il colore dell'avatar di ogni movimento
  const catOpts = { rules: o.catRules, patterns: o.catPatterns, installments: o.debts.flatMap((d) => (d.installment ? [d.installment] : [])) };
  // Fra quanti giorni arrivano lo stipendio e la rata dell'auto (quella scelta in Auto, o indovinata dal nome)
  const bankMoves = o.rawMoves ?? o.moves;
  const carLoan = (carSettings ? o.debts.find((d) => d.id === carSettings.loanId) : guessCarLoan(o.debts)) ?? null;
  const nextPays = [
    { key: "stipendio", label: "Stipendio", pay: nextSalary(bankMoves, today) },
    { key: "rata", label: "Rata auto", pay: carLoan?.installment && carLoan.amount > 0 ? nextInstallment(bankMoves, carLoan.installment, today, carLoan.name) : null },
  ].filter((x): x is { key: string; label: string; pay: NextPay } => x.pay !== null);
  const spend = spendableOf(o, deadlines, today);
  // Il voto della salute finanziaria (il dettaglio e lo storico sono in /salute)
  const health = o.moves.length ? healthScore(healthInput(o, today), weights) : null;
  const todayPoints = intraday.map((p) => ({ date: p.at, value: p.total }));
  // Ultimo mese di ogni conto dalle fotografie giornaliere, per la linea accanto al saldo
  const recentDays = o.days.slice(-30);
  const sparkOf = (id: string, name: string) => accountSeries(recentDays, id, name).map((p) => p.value);
  const weekOf = (id: string, name: string, amount: number) => seriesChange(accountSeries(o.days, id, name), amount, today, 7);
  // Un conto sta per scendere sotto la sua soglia e un altro ha margine: il giroconto da fare
  const transfers = (await loadTransfers(o, today).catch(() => [])).filter((x) => daysUntil(today, x.below) <= WARN_DAYS);
  const labels = movementLabels(banks.map((b) => ({ aspsp: { name: b.bank }, accounts: b.accounts })), Object.fromEntries(banks.flatMap((b) => b.accounts.map((a) => [prefKey(a), a]))));
  const shownManual = manualAccounts.filter((a) => !o.prefs?.[`m:${a.id}`]?.hidden);
  const hiddenCount = banks.flatMap((b) => b.accounts).filter((a) => a.hidden).length + manualAccounts.length - shownManual.length;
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
        .map((a) => ({ key: a.uid, label: `${b.bank}, ${a.nick ?? a.label}`, value: a.amount ?? 0 })),
    ),
    ...manualAccounts.filter((a) => a.currency === "EUR" && a.amount > 0).map((a) => ({ key: a.id, label: a.name, value: a.amount })),
  ].sort((a, b) => b.value - a.value);
  // Per le quote del Dettaglio: quello che hai (liquidità positiva + investito), senza debiti e beni
  const owned = Math.max(0, t.cash) + t.invested;
  // Nell'ordine scelto in Conti; senza, le banche con più soldi in alto. Fuori quelle con tutti i conti nascosti
  const sortedBanks = orderBanks(banks).filter((b) => b.accounts.length === 0 || b.accounts.some((a) => !a.hidden));
  const bondsKnown = bonds.filter((b) => b.valueSource !== "nominale");
  const bondsCapital = bondsKnown.reduce((s, b) => s + b.capital, 0);
  const bondsGain = bondsKnown.reduce((s, b) => s + b.value - b.capital, 0);
  const pct = (n: number) => new Intl.NumberFormat("it-IT", { style: "percent", maximumFractionDigits: 0 }).format(n);
  const months1 = (n: number) => new Intl.NumberFormat("it-IT", { maximumFractionDigits: 1 }).format(n);
  const eur0 = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: "always" }).format(n);
  const monthLong = (ym: string) => new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("it-IT", { month: "long", timeZone: "UTC" });
  const clock = (iso: string) => new Date(iso).toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Rome" });
  const rate1 = (n: number) => `${new Intl.NumberFormat("it-IT", { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(n)}%`;
  // Variazione del patrimonio netto nell'ultimo mese, dalle fotografie giornaliere
  const month = changeSince(o.days, 30);

  return (
    <main className="container">
      <Nav current="/" />
      <AutoRefresh pending={o.refreshing} everyMs={EVERY_MS} />

      {actionError && <div className="notice error">{actionError}</div>}

      {o.isEmpty ? (
        <div className="card empty">
          <p>Collega una banca o aggiungi a mano un conto, un investimento o un buono.</p>
          <Link className="btn btn-primary" href="/connect">Collega la prima banca</Link>
        </div>
      ) : (
        <>
          <section className="hero balance-card" aria-labelledby="hero-label">
            <div className="hero-top">
              <span id="hero-label" className="hero-label">Patrimonio netto</span>
              <span className="hero-stamp" title="La pagina si aggiorna da sola ogni minuto; le banche si rileggono al massimo ogni 5 minuti">
                <span className="live-dot" aria-hidden /> {o.refreshing ? "rilettura in corso…" : <>{o.accountsCount} {o.accountsCount === 1 ? "conto" : "conti"} · letti {when(o.oldestFetch)}</>}
              </span>
            </div>
            <div className="hero-value"><CountUp value={t.net} /></div>
            {spend && (
              <Link href="/previsione#puoi-spendere" className="hero-spend">
                <span>Puoi spendere {spend.payday ? "fino allo stipendio" : "nei prossimi 30 giorni"}</span>
                <span className={`hero-alt-value${spend.amount < 0 ? " neg" : ""}`}>{fmt(spend.amount, "EUR")}</span>
                <span className="hero-spend-sub">{spend.amount <= 0 ? "gli impegni superano i soldi liberi" : spend.perDay !== null ? `circa ${eur0(spend.perDay)} al giorno` : "lo stipendio è vicino"}</span>
              </Link>
            )}
            <div className="hero-chips">
              {month && (
                <span className="chip">
                  <Delta now={t.net} before={t.net - month.delta} good="up" suffix={`dal ${shortDate(month.from)}`} />
                </span>
              )}
              {t.bonds > 0 && (
                <span className="chip" title="Conti e buoni postali: i buoni si possono rimborsare quando vuoi">
                  Soldi liquidi <span className="hero-alt-value">{fmt(t.liquid, "EUR")}</span>
                </span>
              )}
              {!!o.transit?.cash.length && (
                <span className="chip" title={o.transit.cash.map((x) => `${shortDate(x.date)}: su ${x.to}${x.from ? ` da ${x.from}` : ""}`).join("; ")}>
                  Ricariche non ancora addebitate <span className="hero-alt-value">{fmt(-o.transit.cash.reduce((s, x) => s + x.amount, 0), "EUR")}</span>
                </span>
              )}
              {!!o.transit?.invest.length && (
                <span className="chip" title="Già usciti dal conto, le quote arrivano in un giorno o due">
                  Acquisti in arrivo <span className="hero-alt-value">{fmt(o.transit.invest.reduce((s, x) => s + x.amount, 0), "EUR")}</span>
                </span>
              )}
              {t.debts > 0 && (
                <span className="chip">
                  Senza debiti <span className="hero-alt-value">{fmt(t.net + t.debts, "EUR")}</span>
                </span>
              )}
              {t.pension > 0 && (
                <span className="chip">
                  Con il fondo pensione <span className="hero-alt-value">{fmt(t.net + t.pension, "EUR")}</span>
                </span>
              )}
              {o.otherCurrencies.map(([cur, amt]) => (
                <span key={cur} className="chip">
                  Fuori dal totale <span className="hero-alt-value">{fmt(amt, cur)}</span>
                </span>
              ))}
            </div>
          </section>

          {/* Le cose che si fanno più spesso, a un tocco, come nelle app delle banche */}
          <nav className="quick-actions" aria-label="Azioni rapide">
            {QUICK.map((q) => (
              <Link key={q.href} href={q.href} className="quick-action">
                <span className="quick-icon"><Icon name={q.icon} size={18} /></span>
                <span>{q.label}</span>
              </Link>
            ))}
          </nav>

          {/* Il conto del patrimonio netto, come in un libretto, subito sotto il totale: quello che hai, meno quello che devi */}
          <section className="card ledger" aria-label="Come si arriva al patrimonio netto">
            <AllocationBar
              parts={[
                { key: "cash", label: "Liquidità", value: t.cash, slot: 1 },
                { key: "bfp", label: "Buoni postali", value: t.bonds, slot: 3, tag: BONDS_TAG },
                { key: "etf", label: "ETF e crypto", value: t.holdings, slot: 2 },
              ]}
            />
            {(cards.length > 0 || debts.length > 0) && (
              <div className="alloc-legend ledger-minus" aria-label="Già sottratti dal patrimonio netto">
                {cards.length > 0 && (
                  <Link href="/carte" className="alloc-item ledger-link">
                    <span className="ledger-sign" aria-hidden>−</span>
                    <span className="alloc-label">Carte da addebitare</span>
                    <span className="alloc-pct" />
                    <span className={`alloc-value${t.cards > 0 ? " neg" : ""}`}>{fmt(t.cards > 0 ? -t.cards : 0, "EUR")}</span>
                  </Link>
                )}
                {debts.length > 0 && (
                  <Link href="/debiti" className="alloc-item ledger-link">
                    <span className="ledger-sign" aria-hidden>−</span>
                    <span className="alloc-label">Debiti</span>
                    <span className="alloc-pct" />
                    <span className={`alloc-value${t.debts > 0 ? " neg" : ""}`}>{fmt(-t.debts, "EUR")}</span>
                  </Link>
                )}
              </div>
            )}
            <div className="alloc-item ledger-total">
              <span className="ledger-sign" aria-hidden>=</span>
              <span className="alloc-label">Patrimonio netto</span>
              <span className="alloc-pct" />
              <span className={`alloc-value${t.net < 0 ? " neg" : ""}`}><span className="total-rule">{fmt(t.net, "EUR")}</span></span>
            </div>
          </section>

          {o.failed > 0 && <div className="notice">{o.failed} {o.failed === 1 ? "conto non letto, escluso" : "conti non letti, esclusi"} dai totali.</div>}

          {/* Quello che arriva: come finisce il mese e quanto dura la liquidità */}
          {((forecast && forecast.basis > 0) || autonomy || health || nextPays.length > 0) && (
            <div className="tiles stat-tiles">
              {forecast && forecast.basis > 0 && (
                <Link href="/budget" className="tile tile-link">
                  <span className="tile-label">{forecast.balance < 0 && <span className="status-dot neg" aria-hidden />}Fine {monthLong(forecast.month)}</span>
                  <span className="tile-value">{eur0(forecast.saved)}</span>
                  <span className="tile-sub">
                    risparmio previsto · conto {forecast.balance >= 0 ? "+" : "−"}{eur0(Math.abs(forecast.balance))} · {forecast.daysLeft}{" "}
                    {forecast.daysLeft === 1 ? "giorno" : "giorni"} alla fine
                  </span>
                </Link>
              )}
              {autonomy && (
                <Link href="/budget" className="tile tile-link">
                  <span className="tile-label">{autonomy.months < 3 && <span className={`status-dot ${autonomy.months >= 1 ? "warn" : "neg"}`} aria-hidden />}Autonomia</span>
                  <span className="tile-value">
                    {months1(autonomy.months)} {autonomy.months >= 0.95 && autonomy.months < 1.05 ? "mese" : "mesi"}
                  </span>
                  <span className="tile-sub">{runwayState(autonomy.months)} · {autonomy.account ? `con ${autonomy.account.label}` : `spese medie ${eur0(autonomy.monthly)} al mese`}</span>
                </Link>
              )}
              {nextPays.length > 0 && (
                <Link href="/previsione" className="tile tile-link">
                  <span className="tile-label">{nextPays.some((x) => x.pay.days < 0) && <span className="status-dot warn" aria-hidden />}Prossimi pagamenti</span>
                  <span className="pay-rows">
                    {nextPays.map((x) => (
                      <span key={x.key} className="pay-row">
                        <span>{x.label}</span>
                        <strong className={x.pay.days < 0 ? "neg" : undefined}>{inDays(x.pay.days)}</strong>
                      </span>
                    ))}
                  </span>
                  <span className="tile-sub">
                    {nextPays.map((x) => `${x.key === "stipendio" ? "≈ " : ""}${eur0(x.pay.amount ?? 0)} ${weekDay(x.pay.date)}`).join(" · ")}
                  </span>
                </Link>
              )}
              {health && (
                <Link href="/salute" className="tile tile-link">
                  <span className="tile-label">{health.score < 7 && <span className={`status-dot ${health.score >= 5 ? "warn" : "neg"}`} aria-hidden />}Salute finanziaria</span>
                  <span className="tile-value">{months1(health.score)}<span className="tile-of"> / 10</span></span>
                  <span className="tile-sub">
                    {health.nextScore ? `cosa ti porta a ${health.nextScore}` : "al massimo"} · {[...health.parts].filter((p) => p.weight).sort((a, b) => a.score - b.score)[0]?.label.toLowerCase()} da migliorare
                  </span>
                </Link>
              )}
            </div>
          )}


          {(alerts.length > 0 || transfers.length > 0 || reportReady) && (
            <ul className="alerts" aria-label="Da sistemare">
              {reportReady && (
                <li className="alert report">
                  <Link href={`/report?mese=${lastMonth}`}>
                    Il report di{" "}
                    <strong>{new Date(`${lastMonth}-01T00:00:00Z`).toLocaleDateString("it-IT", { month: "long", timeZone: "UTC" })}</strong> è pronto
                  </Link>
                </li>
              )}
              {transfers.map((t) => (
                <li key={`move:${t.to}`} className="alert warn">
                  <Link href={accountHref(t.to)}>{t.toName} sta per scendere sotto la soglia. {transferText(t, today)}</Link>
                </li>
              ))}
              {alerts.map((a) => (
                <li key={a.key} className={`alert ${a.level}`}>
                  <Link href={a.href}>{a.text}</Link>
                </li>
              ))}
            </ul>
          )}

          {/* Andamento: patrimonio netto e soldi sui conti, uno alla volta (schede senza JavaScript) */}
          <section className="card chart-card tabs" aria-label="Andamento">
            <input type="radio" name="trend-tab" id="tab-today" className="tab-input sr-only" />
            <input type="radio" name="trend-tab" id="tab-net" className="tab-input sr-only" defaultChecked />
            <input type="radio" name="trend-tab" id="tab-cash" className="tab-input sr-only" />
            <div className="tab-head">
              <div className="chart-title">Andamento</div>
              <div className="tab-bar">
                <label htmlFor="tab-today">Oggi</label>
                <label htmlFor="tab-net">Patrimonio netto</label>
                <label htmlFor="tab-cash">Sui conti</label>
              </div>
            </div>
            <div className="tab-panel panel-today">
              {todayPoints.length >= 2 ? (
                <>
                  <p className="chart-note">
                    Patrimonio netto nelle ultime 24 ore, un punto ogni 5 minuti mentre Saldi è aperto. Ultimo alle {clock(todayPoints.at(-1)!.date)}; 7 e 30 giorni in{" "}
                    <Link href="/andamento#oggi">Andamento</Link>.
                  </p>
                  <TrendChart points={todayPoints} label="Patrimonio netto" />
                </>
              ) : (
                <p className="chart-note" style={{ marginBottom: 0 }}>
                  Mentre Saldi è aperto salva un punto ogni 5 minuti: lascia la pagina aperta e qui compare l’andamento della giornata.
                </p>
              )}
            </div>
            <div className="tab-panel panel-net">
              {trend.length >= 2 ? (
                <>
                  <p className="chart-note">
                    Patrimonio netto dal {shortDate(trend[0].date)}. Tutto nel tempo in <Link href="/andamento">Andamento</Link>.
                  </p>
                  <TrendChart points={trend} label="Patrimonio netto" />
                </>
              ) : (
                <p className="chart-note" style={{ marginBottom: 0 }}>
                  Ogni giorno viene salvato il totale: da domani qui compare la linea dell’andamento.
                </p>
              )}
            </div>
            <div className="tab-panel panel-cash">
              {accountsTrend.length >= 2 ? (
                <>
                  <p className="chart-note">
                    <strong>{fmt(t.cash, "EUR")}</strong>: somma dei saldi di tutti i conti, senza investimenti, buoni, carte e debiti, dal{" "}
                    {shortDate(accountsTrend[0].date)}.
                  </p>
                  <TrendChart points={accountsTrend} label="Sui conti" />
                </>
              ) : (
                <p className="chart-note">
                  <strong>{fmt(t.cash, "EUR")}</strong>: somma dei saldi di tutti i conti. Ogni giorno viene salvata: da domani qui compare la linea dell’andamento.
                </p>
              )}
              {accountRows.length > 1 && (
                <div className="split-sub">
                  <HoldingBars caption="Conto per conto" rows={accountRows} slot={1} />
                </div>
              )}
            </div>
          </section>

          {lastMoves.length > 0 && (
            <section className="card chart-card">
              <div className="bank-head">
                <div className="chart-title">Ultimi movimenti</div>
                <Link className="btn btn-ghost" href="/movimenti">Tutti ›</Link>
              </div>
              <div className="tx-list">
                {lastMoves.map((m) => (
                  <Link key={m.id} href={`/movimenti?q=${encodeURIComponent(displayParty(m.party))}`} className="tx tx-link">
                    <TxAvatar party={displayParty(m.party)} color={avatarColor(m.kind, m.amount, m.kind === "out" && m.currency === "EUR" ? CATEGORIES[categorize(m, catOpts)].color : undefined)} />
                    <span className="tx-party">{displayParty(m.party)}</span>
                    <span className="tx-meta">
                      {shortDate(m.date)}, {labels[m.account] ?? m.account}
                      {m.info?.pending ? " · in attesa" : ""}
                    </span>
                    <span className={`tx-amount${m.amount > 0 ? " in" : ""}`}>{m.amount > 0 ? "+" : ""}{fmt(m.amount, m.currency)}</span>
                  </Link>
                ))}
              </div>
            </section>
          )}

          {inflation && (
            <div className="card groups">
              {inflation && (() => {
                const last = inflation.series.at(-1)!;
                const impact = wealthImpact(inflation, t, o.days);
                const { state, tone } = inflationState(last.rate);
                return (
                  <Group
                    icon={["flame", "warn"]}
                    title="Inflazione in Italia"
                    meta={
                      impact && last.rate > 0 && impact.net.amount > 0
                        ? <>In un anno costa al patrimonio <span className="infl-amt">{fmt(-Math.round(impact.net.loss), "EUR")}</span></>
                        : "Prezzi rispetto a un anno prima"
                    }
                    sum={
                      <span className="fold-sum">
                        {rate1(last.rate)}
                        <span className={`runway-state ${tone}`}>{state}</span>
                      </span>
                    }
                  >
                    <InflationCard bare inf={inflation} impact={impact} />
                  </Group>
                );
              })()}
            </div>
          )}

          <h2 className="section-head">Dove sono i soldi</h2>
          <p className="chart-note">
            I tuoi {fmt(owned, "EUR")}: liquidi {share((Math.max(0, t.cash) + t.bonds) / (owned || 1))}
            {t.bonds > 0 && <> (conti {share(Math.max(0, t.cash) / (owned || 1))}, buoni postali {share(t.bonds / (owned || 1))})</>}, investimenti{" "}
            {share(t.holdings / (owned || 1))}. La percentuale di ogni riga è la sua parte del totale; tocca una riga per i singoli conti, e un conto per la sua scheda.
            {hiddenCount > 0 && <> <Link href="/conti#ordine">{hiddenCount === 1 ? "1 conto nascosto" : `${hiddenCount} conti nascosti`}</Link>, già nel totale.</>}
          </p>

          <div className="card groups">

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
                  icon={["bank", "s1"]}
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
                      <Link className="btn btn-ghost" href="/conti#ordine">Ordina</Link>
                      <Link className="btn btn-ghost" href={`/banca/${b.sessionId}`}>Correggi</Link>
                      <form method="post" action="/api/eb/disconnect">
                        <input type="hidden" name="sessionId" value={b.sessionId} />
                        <button className="btn btn-ghost danger" type="submit">Scollega</button>
                      </form>
                    </>
                  }
                >
                  {b.accounts.filter((a) => !a.hidden).map((a) => (
                    <Link key={a.uid} href={accountHref(a.uid)} className="account live-account acct-link">
                      <div>
                        <div className="account-label">{a.nick ?? a.label}</div>
                        {(a.iban || a.manualAt || a.staleAt) && (
                          <div className="account-iban">
                            {maskIban(a.iban)}
                            {a.manualAt && <>{a.iban ? ", " : ""}saldo manuale del {when(a.manualAt)}</>}
                            {!a.manualAt && a.staleAt && <>{a.iban ? ", " : ""}banca non raggiungibile, saldo del {when(a.staleAt)}</>}
                          </div>
                        )}
                      </div>
                      <Spark values={sparkOf(a.uid, `${b.bank}, ${a.label}`)} />
                      {a.amount !== null ? (
                        <div>
                          <div className={`amount${a.amount < 0 ? " neg" : ""}`}>{fmt(a.amount, a.currency)}</div>
                          {a.currency === "EUR" && <WeekChange c={weekOf(a.uid, `${b.bank}, ${a.label}`, a.amount)} />}
                        </div>
                      ) : (
                        <div className="err">{a.error}</div>
                      )}
                    </Link>
                  ))}
                </Group>
              );
            })}

            {shownManual.length > 0 && (
              <Group
                icon={["wallet", "s1"]}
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
                {shownManual.map((a) => (
                  <div key={a.id} className="account live-account">
                    <div>
                      <Link className="account-label" href={accountHref(`m:${a.id}`)}>{a.name}</Link>
                      <div className="account-iban">Aggiornato {when(a.updatedAt)}</div>
                    </div>
                    <Spark values={sparkOf(`m:${a.id}`, a.name)} />
                    <div>
                      <div className={`amount${a.amount < 0 ? " neg" : ""}`} style={{ textAlign: "right" }}>{fmt(a.amount, a.currency)}</div>
                      {a.currency === "EUR" && <WeekChange c={weekOf(`m:${a.id}`, a.name, a.amount)} />}
                      <QuickEdit kind="manual" id={a.id} value={a.amount} />
                    </div>
                  </div>
                ))}
              </Group>
            )}

            {(holdings.length > 0 || portfolioError) && (
              <Group
                icon={["chart", "s2"]}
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
                icon={["ticket", "s3"]}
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
                      {b.maturityNet !== null && b.maturityDate && !b.matured && (
                        <div className="account-iban">
                          A scadenza ({b.maturityDate.slice(0, 4)}): {b.maturityValue != null ? "" : "≈ "}{fmt(b.maturityNet, "EUR")}
                        </div>
                      )}
                      {b.looksLikeMaturity && (
                        <div className="account-iban estimate">
                          Il valore inserito è quasi quello a scadenza: così contano già interessi che arriveranno nel {b.maturityDate?.slice(0, 4)}. Se è così, apri «Inserisci valore» e tocca «È a scadenza».
                        </div>
                      )}
                      {b.valueSource !== "manuale" && (
                        <div className="account-iban estimate">
                          {b.valueSource === "stima" ? "Stima dal tasso, può essere molto diversa" : b.valueSource === "scadenza" ? "Stima dal valore a scadenza, approssimata" : "Valore nominale, senza interessi"}: inserisci il valore di rimborso netto di oggi dall’app BancoPosta.
                        </div>
                      )}
                    </div>
                    <div>
                      <div className="amount" style={{ textAlign: "right" }}>
                        {(b.valueSource === "stima" || b.valueSource === "scadenza") && "≈ "}{fmt(b.value, "EUR")}
                      </div>
                      <QuickEdit kind="bond" id={b.id} value={b.valueSource === "manuale" ? b.value : null}
                        summary="Inserisci valore" placeholder="es. 2.064,00"
                        extra={b.looksLikeMaturity ? { action: "maturity", label: "È a scadenza" } : b.valueSource === "manuale" && (b.grossRate !== null || b.maturityValue != null) ? { action: "estimate", label: "Usa stima" } : undefined} />
                    </div>
                  </div>
                ))}
              </Group>
            )}

            {(pensionFunds.length > 0 || pub) && (
              <Group
                icon={["umbrella", "s5"]}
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
                icon={["card", "neg"]}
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
          </div>
        </>
      )}
    </main>
  );
}
