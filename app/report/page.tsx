import Link from "next/link";
import { headers } from "next/headers";
import { Nav } from "@/app/nav";
import { FlowChart, HoldingBars } from "@/app/charts";
import { Delta } from "@/app/delta";
import { psuHeadersFrom } from "@/lib/data";
import { hasStore, listSessions } from "@/lib/store";
import { loadMovements, withOlder, type MovementsResult } from "@/lib/transactions";
import { analysisMoves } from "@/lib/analysis-store";
import { listDebts } from "@/lib/debts";
import { loadCatOpts } from "@/lib/cat-store";
import { getBudget } from "@/lib/budget-store";
import { todayRome } from "@/lib/history";
import { CATEGORIES, spendingByCategory, type CatOpts } from "@/lib/categories";
import { monthReport, reportMonths, type MonthTotals } from "@/lib/report";
import { forecastMonth } from "@/lib/budget";
import { addMonths } from "@/lib/budget";
import { averageMonth, monthlyFlows, topSpending } from "@/lib/flows";
import { CALENDAR, periodEnd, periodOf, periodRange, periodStart, type PeriodCfg } from "@/lib/period";
import { payPeriod } from "@/lib/pay-period";

export const dynamic = "force-dynamic";

const MAX_MONTHS = 12;

const eur = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" }).format(n);
const eur0 = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: "always" }).format(n);
const pct = (n: number) => new Intl.NumberFormat("it-IT", { style: "percent", maximumFractionDigits: 0 }).format(n);
const monthName = (ym: string) => new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("it-IT", { month: "long", year: "numeric", timeZone: "UTC" });
const shortDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("it-IT", { day: "numeric", month: "short", timeZone: "UTC" });

function Tile({ label, k, t, prev, good, suffix }: { label: string; k: keyof MonthTotals; t: MonthTotals; prev: MonthTotals | null; good: "up" | "down"; suffix?: string }) {
  const v = t[k] ?? 0;
  return (
    <div className="tile">
      <span className="tile-label">{label}</span>
      <span className={`tile-value${k === "saved" && v < 0 ? " neg" : ""}`}>{eur0(v)}</span>
      <span className="tile-sub">
        <Delta now={v} before={prev ? (prev[k] ?? 0) : null} good={good} suffix={suffix} />
      </span>
    </div>
  );
}

/**
 * Il mese dei conti, anche quello in corso: entrate, uscite e risparmio a confronto con il mese prima,
 * le categorie con le loro spese, le spese più grandi e dove vanno i soldi. In fondo, mese per mese.
 */
export default async function ReportPage({ searchParams }: PageProps<"/report">) {
  const sp = await searchParams;
  let data: MovementsResult | null = null;
  let cat: CatOpts = {};
  let goal: number | null = null;
  let p: PeriodCfg = CALENDAR;
  let hasBanks = false;
  let error: string | null = null;
  if (hasStore()) {
    try {
      const psu = psuHeadersFrom(await headers());
      let budget;
      [hasBanks, budget, data, cat] = await Promise.all([
        listSessions().then((s) => s.length > 0),
        getBudget(),
        listSessions().then((s) => (s.length ? loadMovements(psu).then(async (r) => ({ ...r, moves: await analysisMoves(await withOlder(r.moves)) })) : null)),
        listDebts().then(loadCatOpts),
      ]);
      goal = budget.goal;
      p = payPeriod(budget, data?.moves ?? []);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
  }
  const moves = data?.moves ?? [];
  const today = todayRome();
  const current = periodOf(today, p);
  // Tra un file caricato e i movimenti della banca possono esserci mesi vuoti: non si propongono
  const withMoves = new Set(moves.map((m) => periodOf(m.date, p)));
  // Il mese in corso, poi i mesi interi dal più recente
  const months = moves.length ? [current, ...reportMonths(moves, today, p).filter((m) => m !== current && withMoves.has(m))] : [];
  const month = typeof sp.mese === "string" && months.includes(sp.mese) ? sp.mese : months[0];
  // I mesi recenti come sempre; gli anni prima (dai file caricati) in una pastiglia sola, che si apre nei suoi mesi
  const recentMonths = months.filter((m) => m > addMonths(current, -MAX_MONTHS));
  const past = month && !recentMonths.includes(month) ? month.slice(0, 4) : null;
  const pills = past ? months.filter((m) => m.startsWith(past)) : recentMonths;
  const olderYears = [...new Set(months.slice(recentMonths.length).map((m) => m.slice(0, 4)))].filter((y) => y !== past);
  const r = month ? monthReport(moves, month, today, cat, goal, p) : null;
  const max = r ? Math.max(...r.categories.map((c) => Math.max(c.total, c.prev ?? 0)), 0) : 0;

  // Le spese di ogni categoria nel mese scelto (fino a oggi per quello in corso)
  const from = month ? periodStart(month, p) : today;
  const to = month ? (r?.partial ? today : periodEnd(month, p)) : today;
  const catMoves = new Map(month ? spendingByCategory(moves, from, to, cat).map((c) => [c.key, c.moves]) : []);
  const top = month ? topSpending(moves.filter((m) => m.date <= to), from, 8) : [];
  const forecast = r?.partial && moves.length ? forecastMonth(moves, today, p) : null;
  // Tabella e medie restano sui mesi recenti, come prima dei file caricati
  const recentFrom = periodStart(recentMonths.at(-1) ?? current, p);
  const flows = monthlyFlows(moves.filter((m) => m.date >= recentFrom), p);
  const avg = averageMonth(flows, current);
  const oldest = moves.at(-1)?.date ?? null;

  return (
    <main className="container">
      <Nav current="/report" />
      <h1 className="page-title">Report</h1>
      <p className="page-lead">
        Un mese alla volta, anche quello in corso: entrate, uscite, risparmio e categorie a confronto con il mese prima. Il 1° di ogni mese arriva anche come notifica.
      </p>

      {error && <div className="notice error">{error}</div>}
      {!hasBanks && !error && (
        <div className="card empty">
          <p>Il report si fa con i movimenti delle banche collegate.</p>
          <Link className="btn btn-primary" href="/connect">Collega una banca</Link>
        </div>
      )}
      {data && data.errors.length > 0 && (
        <div className="notice">
          Non letti: {data.errors.join("; ")}. Se il consenso è vecchio, ricollega la banca da <Link href="/connect">Collega banca</Link>.
        </div>
      )}

      {months.length > 1 && (
        <nav className="periods" aria-label="Mese">
          {pills.map((m) => (
            <Link key={m} className="period" href={`/report?mese=${m}`} aria-current={m === month ? "page" : undefined} title={periodRange(m, p) ?? undefined}>
              {monthName(m)}
              {m === current && " · in corso"}
            </Link>
          ))}
          {olderYears.map((y) => <Link key={y} className="period" href={`/report?mese=${months.find((m) => m.startsWith(y))}`}>{y}</Link>)}
          {past && <Link className="period" href="/report">Mesi recenti</Link>}
        </nav>
      )}

      {hasBanks && !r && !error && (
        <div className="card empty">
          <p>Nessun movimento letto finora.</p>
        </div>
      )}

      {r && (
        <>
          <h2 className="report-month">
            {monthName(r.month)}
            {r.partial && <span className="badge">in corso</span>}
          </h2>
          <p className="chart-note">
            {periodRange(r.month, p) && <>Dal {periodRange(r.month, p)!.replace(" – ", " al ")}. </>}
            {r.partial && <>Numeri fino a oggi{r.prevLabel ? `, confrontati con lo stesso tratto del mese prima` : ""}.</>}
          </p>
          <div className="tiles">
            <Tile label="Entrate" k="income" t={r.totals} prev={r.prev} good="up" />
            <Tile label="Uscite" k="spending" t={r.totals} prev={r.prev} good="down" />
            <Tile label={r.partial ? "Risparmiati finora" : "Risparmiati"} k="saved" t={r.totals} prev={r.prev} good="up" />
            {forecast && forecast.basis > 0 && (
              <Link href="/budget" className="tile tile-link">
                <span className="tile-label">Conto a fine mese</span>
                <span className={`tile-value${forecast.balance < 0 ? " neg" : ""}`}>{forecast.balance > 0 ? "+" : forecast.balance < 0 ? "−" : ""}{eur0(Math.abs(forecast.balance))}</span>
                <span className="tile-sub">previsto, con {eur0(forecast.saved)} di risparmio</span>
              </Link>
            )}
          </div>
          <p className="chart-note report-line">
            {r.prevLabel && r.prev && <>Le frecce sono {r.prevLabel}. </>}
            {r.totals.rate !== null && <>Hai messo da parte il <strong>{pct(r.totals.rate)}</strong> delle entrate. </>}
            <>Il conto corrente {r.totals.balance >= 0 ? "è salito" : "è sceso"} di <strong>{eur0(Math.abs(r.totals.balance))}</strong> (entrate − uscite − risparmi){r.totals.balance < 0 ? ": hai usato soldi che avevi già" : ""}. </>
            {r.goal && !r.partial && (r.goal.reached ? <>Obiettivo di {eur0(r.goal.amount)} raggiunto. </> : <>Obiettivo di {eur0(r.goal.amount)} mancato di {eur0(r.goal.amount - r.totals.saved)}. </>)}
            {!r.prev && <>Il mese prima non è stato letto tutto: niente confronto.</>}
          </p>

          <section className="card chart-card">
            <div className="chart-title">Per categoria</div>
            <p className="chart-note">
              {r.prev && <>Barra piena: questo mese; linea sottile: {r.prevLabel?.replace(/^rispetto a /, "")}. </>}
              Tocca una categoria per le sue spese, e una spesa per spostarla in un’altra categoria. <Link href="/categorie">Le tue correzioni</Link>
            </p>
            {r.categories.length === 0 && <p className="chart-note" style={{ marginBottom: 0 }}>Nessuna spesa in questo mese.</p>}
            <div className="rep-rows">
              {r.categories.map((c) => (
                <details key={c.key} className="rep-item">
                  <summary className="rep-row">
                    <span className={`swatch c${c.color}`} aria-hidden />
                    <span className="rep-label">
                      {c.label}
                      <span className="rec-meta">
                        {c.count} {c.count === 1 ? "spesa" : "spese"}
                      </span>
                    </span>
                    <span className="rep-bars" aria-hidden>
                      <span className={`rep-now c${c.color}`} style={{ width: `${max ? Math.max(1.5, (c.total / max) * 100) : 0}%` }} />
                      {c.prev !== null && <span className="rep-prev" style={{ width: `${max ? (c.prev / max) * 100 : 0}%` }} />}
                    </span>
                    <span className="rep-figs">
                      <span className="amount">{eur0(c.total)}</span>
                      <Delta now={c.total} before={c.prev} good="down" />
                    </span>
                  </summary>
                  <div className="tx-list rep-moves">
                    {(catMoves.get(c.key) ?? []).slice(0, 40).map((m) => (
                      <Link key={m.id} className="tx tx-link" href={`/categorie?p=${encodeURIComponent(m.party)}`} title="Cambia categoria">
                        <span className="tx-party">{m.party}</span>
                        <span className="tx-meta">{shortDate(m.date)}, {m.account} · cambia categoria</span>
                        <span className="tx-amount">{eur(m.amount)}</span>
                      </Link>
                    ))}
                  </div>
                </details>
              ))}
            </div>
          </section>

          {(r.biggest.length > 0 || top.length > 0) && (
            <div className="duo">
              {r.biggest.length > 0 && (
                <section className="card chart-card">
                  <div className="chart-title">Le spese più grandi</div>
                  <div className="tx-list">
                    {r.biggest.map((b, i) => (
                      <div key={i} className="due">
                        <span className="due-date">{shortDate(b.date)}</span>
                        <span className="rec-main">
                          <span className="tx-party">{b.party}</span>
                          <span className="rec-meta">{CATEGORIES[b.category].label}</span>
                        </span>
                        <span className="due-amt">{eur0(b.amount)}</span>
                      </div>
                    ))}
                  </div>
                </section>
              )}
              {top.length > 0 && (
                <section className="card chart-card">
                  <HoldingBars caption="Dove vanno i soldi" rows={top.map((t) => ({ key: t.party, label: `${t.party}${t.count > 1 ? ` (${t.count})` : ""}`, value: t.total }))} slot={3} />
                </section>
              )}
            </div>
          )}
        </>
      )}

      {flows.length > 0 && (
        <>
          <h2 className="section-head">Mese per mese</h2>
          {avg && (
            <div className="tiles">
              <div className="tile">
                <span className="tile-label">Entrate al mese</span>
                <span className="tile-value">{eur0(avg.income)}</span>
                <span className="tile-sub">media di {avg.months} {avg.months === 1 ? "mese" : "mesi"}</span>
              </div>
              <div className="tile">
                <span className="tile-label">Uscite al mese</span>
                <span className="tile-value">{eur0(avg.spending)}</span>
                <span className="tile-sub">esclusi i soldi messi da parte</span>
              </div>
              <div className="tile">
                <span className="tile-label">Risparmi al mese</span>
                <span className={`tile-value${avg.saved < 0 ? " neg" : ""}`}>{eur0(avg.saved)}</span>
                <span className="tile-sub">
                  {avg.income > 0 ? `tasso di risparmio ${pct(avg.saved / avg.income)}` : "nessuna entrata"} · conto {avg.balance >= 0 ? "+" : "−"}{eur0(Math.abs(avg.balance))}
                </span>
              </div>
            </div>
          )}
          <section className="card chart-card">
            <p className="chart-note">
              {p.start > 1 && <>Ogni mese va dal {p.start} al {p.start - 1} del mese dopo e porta il nome del mese in cui finisce (lo cambi in <Link href="/budget#imposta">Budget</Link>). </>}
              Il mese in corso è parziale{flows.length > 1 ? " e il primo può esserlo" : ""}. I giroconti tra i tuoi conti non contano; i bonifici verso broker, buoni e salvadanai, e quelli a te stesso con causale “accantonamento” o “risparmio”, sono soldi messi da parte, non spese. Il risparmio è quello che metti da parte (il bonifico a un tuo conto conta nel giorno in cui arriva), il tasso è risparmio / entrate e “conto” è quanto è salito o sceso il conto corrente: entrate − uscite − risparmio.
            </p>
            <FlowChart
              rows={flows
                .slice()
                .reverse()
                .map((f) => ({ key: f.month, label: monthName(f.month), income: f.income, spending: f.spending, invested: f.invested }))}
            />
            {avg && (
              <p className="chart-note" style={{ margin: "16px 0 0" }}>
                Con {eur0(Math.max(0, avg.saved))} al mese il simulatore in <Link href="/consigli">Verso il milione</Link> usa i tuoi numeri veri.
              </p>
            )}
          </section>
          {oldest && (
            <p className="chart-note">
              Movimenti dal {new Date(`${oldest}T00:00:00Z`).toLocaleDateString("it-IT", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}: l’elenco completo è in{" "}
              <Link href="/movimenti">Movimenti</Link>.
            </p>
          )}
        </>
      )}
    </main>
  );
}
