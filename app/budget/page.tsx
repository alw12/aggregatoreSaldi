import Link from "next/link";
import { headers } from "next/headers";
import { Nav } from "@/app/nav";
import { RunwayCard } from "@/app/runway";
import { SavingsChart } from "@/app/charts";
import { liquidAccounts, runwayFunds, runwayOn, type FundAccount } from "@/lib/runway-funds";
import { noSpend } from "@/lib/no-spend";
import { loadCards } from "@/lib/cards";
import { listManualAccounts } from "@/lib/manual";
import { loadDashboard } from "@/lib/data";
import { psuHeadersFrom } from "@/lib/data";
import { hasStore, listSessions } from "@/lib/store";
import { loadMovements } from "@/lib/transactions";
import { analysisMoves } from "@/lib/analysis-store";
import { microCfg } from "@/lib/anomalies";
import { listDebts, type Debt } from "@/lib/debts";
import { getBudget } from "@/lib/budget-store";
import { listCatRules, loadCatOpts } from "@/lib/cat-store";
import type { CatOpts } from "@/lib/categories";
import { todayRome } from "@/lib/history";
import { listDeadlines } from "@/lib/deadline-store";
import type { Deadline } from "@/lib/deadlines";
import { plannedInPeriod } from "@/lib/planned";
import { CATEGORIES, type CategoryKey } from "@/lib/categories";
import { payoff } from "@/lib/finance";
import type { Movement } from "@/lib/flows";
import { suggestLimits } from "@/lib/limit-plan";
import {
  EMPTY_BUDGET,
  addMonths,
  budgetLines,
  forecastMonth,
  goalHistory,
  recurringDue,
  monthlyOf, recurringSpending,
  usualByCategory,
  BUDGET_WARN,
  displayParty,
  type BudgetSettings,
} from "@/lib/budget";
import { periodDay, periodDays, periodOf, periodRange, MAX_START } from "@/lib/period";
import { payPeriod } from "@/lib/pay-period";

export const dynamic = "force-dynamic";

const eur = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" }).format(n);
const eur0 = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: "always" }).format(n);
const monthName = (ym: string, year = true) =>
  new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("it-IT", { month: "long", ...(year ? { year: "numeric" } : {}), timeZone: "UTC" });
const shortDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("it-IT", { day: "numeric", month: "short", timeZone: "UTC" });
const it = (n: number) => String(n).replace(".", ",");
const signed0 = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${eur0(Math.abs(n))}`;

// Le rate hanno già il loro piano in Debiti: niente tetto
// Calcolate a ogni richiesta: comprendono le categorie personalizzate, registrate leggendo le regole
const limitable = () => (Object.keys(CATEGORIES) as CategoryKey[]).filter((k) => k !== "rate");

/** Questo mese, budget per categoria, obiettivo di risparmio, spese ricorrenti e fine dei debiti. */
export default async function BudgetPage({ searchParams }: PageProps<"/budget">) {
  const sp = await searchParams;
  const formError = typeof sp.error === "string" ? sp.error : null;
  const saved = sp.ok === "1";

  let moves: Movement[] = [];
  let debts: Debt[] = [];
  let budget: BudgetSettings = EMPTY_BUDGET;
  let cat: CatOpts = {};
  let cash: number | null = null;
  let owed = 0;
  let accounts: FundAccount[] = [];
  let hasBanks = false;
  let error: string | null = null;
  let deadlines: Deadline[] = [];
  if (hasStore()) {
    try {
      const psu = psuHeadersFrom(await headers());
      // Prima i movimenti: scalano le rate passate, poi i debiti sono aggiornati
      const movesP = listSessions().then((s) => (s.length ? loadMovements(psu).then((r) => analysisMoves(r.moves)) : []));
      // Liquidità come in Panoramica (conti in EUR letti + conti manuali) e quanto addebiteranno le carte
      let banks, manual, cards;
      [hasBanks, moves, debts, budget, banks, manual, cards] = await Promise.all([
        listSessions().then((s) => s.length > 0),
        movesP,
        movesP.then(() => listDebts()),
        getBudget(),
        loadDashboard(psu),
        listManualAccounts(),
        loadCards(),
        listCatRules().catch(() => ({})), // già in memoria per loadCatOpts
      ]);
      deadlines = await listDeadlines().catch(() => []);
      cat = await loadCatOpts(debts);
      cash =
        banks.flatMap((b) => b.accounts).reduce((t, a) => t + (a.currency === "EUR" && a.amount !== null ? a.amount : 0), 0) +
        manual.reduce((t, a) => t + (a.currency === "EUR" ? a.amount : 0), 0);
      accounts = liquidAccounts({ banks, manual });
      owed = cards.reduce((t, c) => t + c.balance, 0);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
  }

  const today = todayRome();
  // Il mese dei conti: dal 1° o dal giorno scelto (es. dal 27, quando arriva lo stipendio)
  const p = payPeriod(budget, moves);
  const month = periodOf(today, p);
  const range = periodRange(month, p);
  // Spese programmate (Scadenze con importo e categoria) da oggi a fine mese
  const planned = plannedInPeriod(deadlines, today, p);
  const plannedTotal = planned.reduce((t, x) => t + x.amount, 0);
  const f = forecastMonth(moves, today, p, planned);
  const rec = recurringSpending(moves, today, cat);
  const due = recurringDue(rec, today, p);
  const dueTotal = due.reduce((s, r) => s + r.amount, 0);
  const recTotal = rec.reduce((s, r) => s + monthlyOf(r), 0);
  const lines = budgetLines(moves, budget.limits, today, cat, p, planned);
  const micro = microCfg(budget.micro);
  const usual = usualByCategory(moves, today, cat, p);
  const proposals = suggestLimits(moves, budget, today, cat, p);
  const goal = budget.goal;
  const history = goalHistory(moves, goal, today, p);
  const pace = (periodDay(today, p) / periodDays(month, p)) * 100;
  const available = goal !== null ? f.income.expected - goal - f.spending.sofar - dueTotal - plannedTotal : null;
  const loans = debts
    .filter((d) => d.installment && d.amount > 0)
    .map((d) => ({ d, plan: payoff(d.amount, d.installment!, d.rate ?? 0) }));
  const hasMoves = moves.length > 0;
  // Sul conto emergenze, se scelto; altrimenti su tutta la liquidità meno le carte
  const autonomy = cash !== null ? runwayOn(runwayFunds(accounts, cash, owed, budget.runwayAccount), moves, today, p) : null;
  const ns = hasMoves ? noSpend(moves, today, cat) : null;

  return (
    <main className="container">
      <Nav current="/budget" />
      <h1 className="page-title">Budget</h1>
      <p className="page-lead">Come finisce il mese, quanto puoi ancora spendere e quali spese tornano ogni mese.</p>

      {error && <div className="notice error">{error}</div>}
      {formError && <div className="notice error">{formError}</div>}
      {saved && <div className="notice ok">Salvato.</div>}
      {!hasBanks && !error && (
        <div className="card empty">
          <p>Il budget si calcola dai movimenti delle banche collegate.</p>
          <Link className="btn btn-primary" href="/connect">Collega una banca</Link>
        </div>
      )}

      {hasMoves && (
        <section className="card chart-card">
          <div className="chart-title">
            <span style={{ textTransform: "capitalize" }}>{monthName(month)}</span>
            {range && <span className="tx-dim" style={{ fontWeight: 400 }}> · dal {range.replace(" – ", " al ")}</span>}
          </div>
          <p className="chart-note">
            {f.basis
              ? `Previsione dai ${f.basis === 1 ? "movimenti dell’ultimo mese intero" : `ultimi ${f.basis} mesi interi`}: le spese che di solito arrivano dopo oggi contano al loro posto.`
              : "Serve almeno un mese intero di movimenti per la previsione: per ora vedi solo quanto hai speso."}
          </p>
          <div className="tiles">
            <div className="tile">
              <span className="tile-label">Speso finora</span>
              <span className="tile-value">{eur0(f.spending.sofar)}</span>
              <span className="tile-sub">entrate finora {eur0(f.income.sofar)}</span>
            </div>
            {f.basis > 0 && (
              <div className="tile">
                <span className="tile-label">Uscite a fine mese</span>
                <span className="tile-value">{eur0(f.spending.expected)}</span>
                <span className="tile-sub">previste, con entrate di {eur0(f.income.expected)}</span>
              </div>
            )}
            {f.basis > 0 && (
              <div className="tile">
                <span className="tile-label">Risparmio previsto</span>
                <span className="tile-value">{eur0(f.saved)}</span>
                <span className="tile-sub">
                  {goal === null ? "nessun obiettivo impostato" : f.saved >= goal ? `obiettivo di ${eur0(goal)} raggiunto` : `${eur0(goal - f.saved)} sotto l’obiettivo`} · conto{" "}
                  <span className={f.balance < 0 ? "neg-text" : undefined}>{signed0(f.balance)}</span>
                </span>
              </div>
            )}
          </div>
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

      {autonomy && (
        <RunwayCard r={autonomy}>
          {accounts.length > 1 && (
            <form className="runway-pick" method="post" action="/api/budget">
              <input type="hidden" name="section" value="runway" />
              <label>
                Calcola su
                <select name="runwayAccount" defaultValue={autonomy.account?.id ?? ""}>
                  <option value="">Tutta la liquidità</option>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.label} · {eur0(a.amount)}
                    </option>
                  ))}
                </select>
              </label>
              <button className="btn btn-ghost" type="submit">Salva</button>
            </form>
          )}
        </RunwayCard>
      )}

      {ns && (
        <section className="card chart-card nospend">
          <div className="chart-title">Giorni senza spese</div>
          <div className="nospend-figs">
            <div>
              <span className="nospend-value">{ns.streak}</span>
              <span className="rec-meta">{ns.streak === 1 ? "giorno di fila" : "giorni di fila"}{ns.todayFree ? ", oggi compreso" : ""}</span>
            </div>
            <div>
              <span className="nospend-value">{ns.monthRecord}</span>
              <span className="rec-meta">record del mese</span>
            </div>
            <div>
              <span className="nospend-value">{ns.monthFree}</span>
              <span className="rec-meta">giorni liberi su {ns.month.length}</span>
            </div>
          </div>
          <div className="nospend-days" aria-label="Il mese giorno per giorno">
            {ns.month.map((d) => (
              <span key={d.date} className={`nospend-day${d.free ? " free" : ""}${d.date === today ? " today" : ""}`} title={`${Number(d.date.slice(8))}: ${d.free ? "nessuna spesa" : "spese"}`}>
                {Number(d.date.slice(8))}
              </span>
            ))}
          </div>
          <p className="chart-note" style={{ margin: "8px 0 0" }}>
            In verde i giorni senza spese. Le spese fisse (abbonamenti, affitto, rate) non contano; le spese con la carta valgono nel giorno dell’acquisto. La sera,
            se non hai speso, arriva un messaggio su Telegram.
          </p>
        </section>
      )}

      {hasMoves && (
        <section className="card chart-card" id="categorie">
          <div className="chart-title">Budget per categoria</div>
          {lines.length === 0 ? (
            <p className="chart-note" style={{ marginBottom: 0 }}>
              Nessun budget impostato. Scegli un tetto al mese per le categorie che vuoi tenere d’occhio{" "}
              <a href="#imposta">qui sotto</a>: ti avviso all’80% e quando lo superi.
            </p>
          ) : (
            <>
              <p className="chart-note">La tacca è dove saresti spendendo in modo uniforme fino a oggi. Avviso all’80% e quando superi il tetto.</p>
              <div className="blines">
                {lines.map((b) => {
                  const ratio = b.spent / b.limit;
                  const state = ratio >= 1 ? "over" : ratio >= BUDGET_WARN ? "warn" : "ok";
                  return (
                    <div key={b.key} className={`bline ${state}`}>
                      <div className="bline-head">
                        <span className={`swatch c${b.color}`} aria-hidden />
                        <span className="bline-label">{b.label}</span>
                        <span className="bline-figs">
                          <strong>{eur0(b.spent)}</strong> di {eur0(b.limit)}
                        </span>
                      </div>
                      <div className="bline-track" title={`${b.label}: ${eur(b.spent)} di ${eur(b.limit)}`}>
                        <span className={`bline-fill c${b.color}`} style={{ width: `${Math.min(100, ratio * 100)}%` }} />
                        <span className="bline-pace" style={{ left: `${pace}%` }} aria-hidden />
                      </div>
                      <div className="bline-sub">
                        {state === "over" ? (
                          <span className="bline-state">Superato di {eur0(b.spent - b.limit)}</span>
                        ) : (
                          <span className={state === "warn" ? "bline-state" : undefined}>
                            Restano {eur0(b.limit - b.spent)}
                          </span>
                        )}
                        {b.usual !== null && <span>di solito {eur0(b.usual)} al mese</span>}
                        {b.planned > 0 && <span>{eur0(b.planned)} programmate entro fine mese</span>}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </section>
      )}

      {proposals.length > 0 && (
        <form className="card" id="tetti" method="post" action="/api/budget">
          <input type="hidden" name="section" value="tetti" />
          <div className="chart-title">Tetti che reggono</div>
          <p className="chart-note">
            Un tetto lontano da quello che spendi lo superi ogni mese e smetti di guardarlo. Propongo di partire poco sotto la tua spesa abituale e scendere un
            gradino ogni mese che lo rispetti.
          </p>
          <div className="plan-list">
            {proposals.map((s) => (
              <div key={s.key} className="plan-row">
                <label className="plan-pick">
                  <input type="checkbox" name="take" value={s.key} defaultChecked={s.reason !== "nuovo"} />
                  <span className="rec-main">
                    <span className="plan-name">{s.label}</span>
                    <span className="rec-meta plan-why">
                      {s.reason === "scendi"
                        ? `il mese scorso hai rispettato ${eur0(s.current!)}: un gradino in meno`
                        : `di solito ${eur0(s.usual)}${s.current ? `, tetto di oggi ${eur0(s.current)}` : ", nessun tetto"}`}
                      {s.target !== null && `; poi giù fino a ${eur0(s.target)}`}
                    </span>
                  </span>
                </label>
                <input className="plan-amt" name={`new_${s.key}`} inputMode="decimal" defaultValue={it(s.proposed)} aria-label={`Nuovo tetto per ${s.label}, in euro`} />
              </div>
            ))}
          </div>
          <button className="btn btn-primary" type="submit">Imposta i tetti scelti</button>
        </form>
      )}

      {hasMoves && (
        <section className="card chart-card">
          <div className="chart-title">Risparmio mese per mese</div>
          <p className="chart-note">
            Quello che metti da parte (broker, buoni, salvadanai, bonifici di accantonamento), come nel <Link href="/report">Report</Link>; “conto” è quanto è
            salito o sceso il conto corrente: entrate − uscite − risparmio.{" "}
            {goal === null ? (
              <>Scegli quanto vuoi mettere da parte ogni mese <a href="#imposta">qui sotto</a>: vedi se sei in linea e quanto puoi ancora spendere.</>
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
                key: month,
                label: monthName(month),
                saved: f.invested,
                expected: f.basis > 0 ? f.saved : null,
                balance: f.basis > 0 ? f.balance : null,
              },
              ...history
                .slice()
                .reverse()
                .map((h) => ({ key: h.month, label: monthName(h.month), saved: h.saved, expected: null, balance: h.balance })),
            ]}
          />
        </section>
      )}

      {hasMoves && (
        <section className="card chart-card">
          <div className="chart-title">Spese ricorrenti</div>
          {rec.length === 0 ? (
            <p className="chart-note" style={{ marginBottom: 0 }}>Nessuna spesa che torna ogni mese con lo stesso importo, per ora.</p>
          ) : (
            <>
              <p className="chart-note">
                Stessa controparte e importo simile ogni mese: <strong>{eur0(recTotal)} al mese</strong>, {eur0(recTotal * 12)} l’anno. Riconosciute dopo almeno due
                mesi; quelle annuali non le vedo.
              </p>
              <div className="tx-list rec-list">
                {rec.map((r) => (
                  <div key={r.key} className="rec">
                    <span className={`swatch c${CATEGORIES[r.category].color}`} aria-hidden />
                    <span className="rec-main">
                      <span className="tx-party" title={r.party}>{displayParty(r.party)}</span>
                      <span className="rec-meta">
                        {CATEGORIES[r.category].label} · {r.months} mesi · {periodOf(r.next, p) === month && periodOf(r.last, p) !== month ? "prossimo" : "poi"} il {shortDate(r.next)}
                      </span>
                    </span>
                    <span className="due-amt">{eur(r.amount)}</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </section>
      )}

      {loans.length > 0 && (
        <section className="card chart-card">
          <div className="chart-title">Fine dei debiti</div>
          <p className="chart-note">
            Con la rata di adesso{loans.some((l) => l.d.rate == null) ? "; senza TAEG conto solo il capitale" : ""}. Dettagli e rimborso anticipato in{" "}
            <Link href="/debiti">Debiti</Link>.
          </p>
          <div className="tiles">
            {loans.map(({ d, plan }) => (
              <div key={d.id} className="tile">
                <span className="tile-label">{d.name}</span>
                <span className="tile-value loan-figure" style={{ textTransform: "capitalize" }}>
                  {plan ? monthName(addMonths(today.slice(0, 7), plan.months)) : "—"}
                </span>
                <span className="tile-sub">
                  {plan ? `ultima rata; poi ${eur0(d.installment!)} al mese in più` : "con questa rata il debito non scende"}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {(hasBanks || goal !== null || lines.length > 0) && (
        <form className="card form-grid" id="imposta" method="post" action="/api/budget">
          <div className="form-title">Obiettivo e budget</div>
          <label>
            Risparmio al mese in €
            <input name="goal" inputMode="decimal" placeholder="es. 300" defaultValue={goal ? it(goal) : undefined} />
          </label>
          <p className="form-hint">Entrate meno uscite. Lascia vuoto per non avere un obiettivo.</p>
          <div className="form-title" style={{ fontSize: 15, marginTop: 8 }}>Il mese dei conti</div>
          <label>
            Il mese comincia il giorno
            <input name="startDay" type="number" inputMode="numeric" min={1} max={MAX_START} placeholder="1" defaultValue={p.start > 1 ? p.start : undefined} />
          </label>
          <p className="form-hint">
            Per esempio 27 se lo stipendio arriva il 27: il mese va dal 27 al 26 del mese dopo e porta il nome del mese in cui finisce (dal 27 novembre al
            26 dicembre è dicembre). Vale per budget, previsione, obiettivo, report, Movimenti e Telegram. Vuoto o 1 = dal 1° alla fine del mese.
          </p>
          <label className="check">
            <input name="startWeekend" type="checkbox" defaultChecked={p.weekend} />
            Segui lo stipendio: il mese comincia il giorno in cui arriva; finché non arriva, dal giorno lavorativo prima se è festa
          </label>
          <div className="form-title" style={{ fontSize: 15, marginTop: 8 }}>Tetto al mese per categoria</div>
          <p className="form-hint">Vuoto = nessun tetto. Accanto vedi quanto spendi di solito.</p>
          <div className="limit-grid">
            {limitable().map((k) => {
              const u = usual.get(k);
              return (
                <label key={k}>
                  <span className="limit-label">
                    <span className={`swatch c${CATEGORIES[k].color}`} aria-hidden />
                    {CATEGORIES[k].label}
                    {u ? <span className="limit-usual">di solito {eur0(u)}</span> : null}
                  </span>
                  <input name={`limit_${k}`} inputMode="decimal" placeholder={u ? String(Math.round(u / 10) * 10) : "—"} defaultValue={budget.limits[k] ? it(budget.limits[k]!) : undefined} />
                </label>
              );
            })}
          </div>
          <div className="form-title" style={{ fontSize: 15, marginTop: 8 }}>Micro-spese</div>
          <p className="form-hint">
            Avviso quando in pochi giorni ci sono tanti piccoli acquisti nella stessa categoria o allo stesso negozio (il caffè, la spesina sotto casa). Le
            spese una tantum, le commissioni e le bollette non contano.
          </p>
          <label>
            Almeno quanti acquisti
            <input name="microCount" type="number" inputMode="numeric" min={2} max={50} defaultValue={micro.count} />
          </label>
          <label>
            Ognuno sotto (€)
            <input name="microMax" inputMode="decimal" defaultValue={it(micro.max)} />
          </label>
          <label>
            In quanti giorni
            <input name="microDays" type="number" inputMode="numeric" min={1} max={31} defaultValue={micro.days} />
          </label>
          <button className="btn btn-primary" type="submit">Salva</button>
        </form>
      )}
    </main>
  );
}
