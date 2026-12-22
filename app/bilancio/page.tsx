import Link from "next/link";
import { headers } from "next/headers";
import { Nav } from "@/app/nav";
import { FlowChart, HoldingBars, SavingsChart } from "@/app/charts";
import { Delta } from "@/app/delta";
import { psuHeadersFrom } from "@/lib/data";
import { hasStore, listSessions } from "@/lib/store";
import { loadMovements, type MovementsResult } from "@/lib/transactions";
import { analysisMoves } from "@/lib/analysis-store";
import { listDebts } from "@/lib/debts";
import { loadCatOpts } from "@/lib/cat-store";
import { getBudget } from "@/lib/budget-store";
import { todayRome } from "@/lib/history";
import { CATEGORIES, spendingByCategory, type CatOpts } from "@/lib/categories";
import { monthReport, reportMonths, type MonthTotals } from "@/lib/report";
import { displayParty, forecastMonth, goalHistory, recurringDue, recurringSpending } from "@/lib/budget";
import { listDeadlines } from "@/lib/deadline-store";
import type { Deadline } from "@/lib/deadlines";
import { plannedInPeriod } from "@/lib/planned";
import { averageMonth, monthlyFlows, topSpending } from "@/lib/flows";
import { CALENDAR, periodCfg, periodEnd, periodOf, periodRange, periodStart, type PeriodCfg } from "@/lib/period";

export const dynamic = "force-dynamic";

const MAX_MONTHS = 12;

const eur = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" }).format(n);
const eur0 = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: "always" }).format(n);
const signed0 = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${eur0(Math.abs(n))}`;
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
 * Bilancio, scheda Mese. Il mese dei conti, anche quello in corso: entrate, uscite e risparmio a confronto con il mese prima,
 * le categorie con le loro spese, le spese più grandi e dove vanno i soldi. Per il mese in corso, come finisce e quanto si può ancora spendere.
 * In fondo, mese per mese.
 */
export default async function MonthPage({ searchParams }: PageProps<"/bilancio">) {
  const sp = await searchParams;
  let data: MovementsResult | null = null;
  let cat: CatOpts = {};
  let goal: number | null = null;
  let deadlines: Deadline[] = [];
  let p: PeriodCfg = CALENDAR;
  let hasBanks = false;
  let error: string | null = null;
  if (hasStore()) {
    try {
      const psu = psuHeadersFrom(await headers());
      let budget;
      [hasBanks, budget, data, cat, deadlines] = await Promise.all([
        listSessions().then((s) => s.length > 0),
        getBudget(),
        listSessions().then((s) => (s.length ? loadMovements(psu).then(async (r) => ({ ...r, moves: await analysisMoves(r.moves) })) : null)),
        listDebts().then(loadCatOpts),
        listDeadlines().catch(() => []),
      ]);
      goal = budget.goal;
      p = periodCfg(budget);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
  }
  const moves = data?.moves ?? [];
  const today = todayRome();
  const current = periodOf(today, p);
  // Il mese in corso, poi i mesi interi dal più recente
  const months = moves.length ? [current, ...reportMonths(moves, today, p).filter((m) => m !== current)].slice(0, MAX_MONTHS) : [];
  const month = typeof sp.mese === "string" && months.includes(sp.mese) ? sp.mese : months[0];
  const r = month ? monthReport(moves, month, today, cat, goal, p) : null;
  const max = r ? Math.max(...r.categories.map((c) => Math.max(c.total, c.prev ?? 0)), 0) : 0;

  // Le spese di ogni categoria nel mese scelto (fino a oggi per quello in corso)
  const from = month ? periodStart(month, p) : today;
  const to = month ? (r?.partial ? today : periodEnd(month, p)) : today;
  const catMoves = new Map(month ? spendingByCategory(moves, from, to, cat).map((c) => [c.key, c.moves]) : []);
  const top = month ? topSpending(moves.filter((m) => m.date <= to), from, 8) : [];
  // Il mese in corso: come finisce e quanto si può ancora spendere, tolte le fisse in arrivo e le spese programmate
  const planned = plannedInPeriod(deadlines, today, p);
  const plannedTotal = planned.reduce((t, x) => t + x.amount, 0);
  const goalF = moves.length ? forecastMonth(moves, today, p, planned) : null;
  const f = r?.partial ? goalF : null;
  const due = f ? recurringDue(recurringSpending(moves, today, cat), today, p) : [];
  const dueTotal = due.reduce((t, x) => t + x.amount, 0);
  const available = f && goal !== null ? f.income.expected - goal - f.spending.sofar - dueTotal - plannedTotal : null;
  const history = goalHistory(moves, goal, today, p);
  const flows = monthlyFlows(moves, p);
  const avg = averageMonth(flows, current);
  const oldest = moves.at(-1)?.date ?? null;

  return (
    <main className="container">
      <Nav current="/bilancio" />
      <h1 className="page-title">Bilancio</h1>
      <p className="page-lead">
        Un mese alla volta, anche quello in corso: entrate, uscite, risparmio e categorie a confronto con il mese prima, e quanto puoi ancora spendere. Il 1° di ogni mese arriva anche come notifica.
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
        <nav className="periods periods-scroll" aria-label="Mese">
          {months.map((m) => (
            <Link key={m} className="period" href={`/bilancio?mese=${m}`} aria-current={m === month ? "page" : undefined} title={periodRange(m, p) ?? undefined}>
              {monthName(m)}
              {m === current && " · in corso"}
            </Link>
          ))}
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
          </div>
          <p className="chart-note report-line">
            {r.prevLabel && r.prev && <>Le frecce sono {r.prevLabel}. </>}
            {r.totals.rate !== null && <>Hai messo da parte il <strong>{pct(r.totals.rate)}</strong> delle entrate. </>}
            <>Il conto corrente {r.totals.balance >= 0 ? "è salito" : "è sceso"} di <strong>{eur0(Math.abs(r.totals.balance))}</strong> (entrate − uscite − risparmi){r.totals.balance < 0 ? ": hai usato soldi che avevi già" : ""}. </>
            {r.goal && !r.partial && (r.goal.reached ? <>Obiettivo di {eur0(r.goal.amount)} raggiunto. </> : <>Obiettivo di {eur0(r.goal.amount)} mancato di {eur0(r.goal.amount - r.totals.saved)}. </>)}
            {!r.prev && <>Il mese prima non è stato letto tutto: niente confronto.</>}
          </p>

          {f && (
            <section className="card chart-card">
              <div className="chart-title">Come finisce il mese</div>
              <p className="chart-note">
                {f.basis
                  ? `Previsione dai ${f.basis === 1 ? "movimenti dell’ultimo mese intero" : `ultimi ${f.basis} mesi interi`}: le spese che di solito arrivano dopo oggi contano al loro posto.`
                  : "Serve almeno un mese intero di movimenti per la previsione: per ora vedi solo i numeri fino a oggi."}
              </p>
              {f.basis > 0 && (
                <dl className="slip-stats">
                  <div>
                    <dt>Uscite a fine mese</dt>
                    <dd>{eur0(f.spending.expected)}</dd>
                    <span>con entrate di {eur0(f.income.expected)}</span>
                  </div>
                  <div>
                    <dt>Risparmio previsto</dt>
                    <dd>{eur0(f.saved)}</dd>
                    <span>
                      {goal === null ? <Link href="/bilancio/budget#imposta">imposta un obiettivo</Link> : f.saved >= goal ? `obiettivo di ${eur0(goal)} raggiunto` : `${eur0(goal - f.saved)} sotto l’obiettivo`}
                    </span>
                  </div>
                  <div>
                    <dt>Conto a fine mese</dt>
                    <dd className={f.balance < 0 ? "neg-text" : undefined}>{signed0(f.balance)}</dd>
                    <span>entrate − uscite − risparmio</span>
                  </div>
                </dl>
              )}
              {available !== null && f.basis > 0 && (
                <p className="chart-note budget-left">
                  {available > 0 ? (
                    <>
                      Per mettere da parte {eur0(goal!)} senza intaccare il conto puoi spendere ancora <strong>{eur0(available)}</strong> fino a fine mese, circa{" "}
                      <strong>{eur0(available / f.daysLeft)} al giorno</strong> per {f.daysLeft} {f.daysLeft === 1 ? "giorno" : "giorni"}.
                    </>
                  ) : (
                    <>
                      Questo mese mettere da parte {eur0(goal!)} senza intaccare il conto non si riesce: anche senza altre spese ti mancano <strong>{eur0(-available)}</strong>, che verrebbero dai soldi che hai già.
                    </>
                  )}
                  {due.length > 0 && <> Ho già tolto le spese fisse che devono ancora passare ({eur0(dueTotal)}).</>}
                  {planned.length > 0 && <> Ho già tolto anche le spese programmate ({eur0(plannedTotal)}).</>}
                </p>
              )}
              {due.length > 0 && (
                <div className="due-list">
                  <div className="due-head">Devono ancora passare questo mese</div>
                  {due.map((r) => (
                    <div key={r.key} className="due">
                      <span className="due-date">{shortDate(r.next)}</span>
                      <span className="tx-party">{displayParty(r.party)}</span>
                      <span className="due-amt">{eur(r.amount)}</span>
                    </div>
                  ))}
                </div>
              )}
              {planned.length > 0 && (
                <div className="due-list">
                  <div className="due-head">
                    Spese programmate entro fine mese · <Link href="/scadenze">Scadenze</Link>
                  </div>
                  {planned.map((x) => (
                    <div key={`${x.id}-${x.date}`} className="due">
                      <span className="due-date">{shortDate(x.date)}</span>
                      <span className="tx-party">
                        {x.name} <span className="tx-dim">· {CATEGORIES[x.category]?.label ?? x.category}</span>
                      </span>
                      <span className="due-amt">{eur(x.amount)}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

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
              {p.start > 1 && <>Ogni mese va dal {p.start} al {p.start - 1} del mese dopo e porta il nome del mese in cui finisce (lo cambi in <Link href="/bilancio/budget#imposta">Budget</Link>). </>}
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
      {moves.length > 0 && goalF && (
        <section className="card chart-card">
          <div className="chart-title">Risparmio mese per mese</div>
          <p className="chart-note">
            Quanto hai messo da parte in ogni mese e come è finito il conto.{" "}
            {goal === null ? (
              <>Scegli quanto vuoi mettere da parte ogni mese in <Link href="/bilancio/budget#imposta">Budget</Link>: vedi se sei in linea e quanto puoi ancora spendere.</>
            ) : (
              <>
                Obiettivo: {eur0(goal)} al mese
                {history.length > 0 && <>, raggiunto {history.filter((h) => h.reached).length} {history.filter((h) => h.reached).length === 1 ? "volta" : "volte"} su {history.length}</>}.
              </>
            )}
          </p>
          <SavingsChart
            goal={goal}
            rows={[
              {
                key: current,
                label: monthName(current),
                saved: goalF.invested,
                expected: goalF.basis > 0 ? goalF.saved : null,
                balance: goalF.basis > 0 ? goalF.balance : null,
              },
              ...history
                .slice()
                .reverse()
                .map((h) => ({ key: h.month, label: monthName(h.month), saved: h.saved, expected: null, balance: h.balance })),
            ]}
          />
        </section>
      )}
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
