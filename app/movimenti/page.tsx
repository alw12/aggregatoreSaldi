import Link from "next/link";
import { headers } from "next/headers";
import { Nav } from "@/app/nav";
import { FlowChart, HoldingBars, PieChart } from "@/app/charts";
import { psuHeadersFrom } from "@/lib/data";
import { hasStore, listSessions } from "@/lib/store";
import { loadMovements, type MovementsResult } from "@/lib/transactions";
import { averageMonth, monthlyFlows, topSpending, type Kind } from "@/lib/flows";
import { todayRome } from "@/lib/history";
import { listDebts } from "@/lib/debts";
import { loadCatOpts } from "@/lib/cat-store";
import { biggestChanges, compareCategories, previousPeriod } from "@/lib/compare";
import { Delta } from "@/app/delta";
import { CATEGORIES, categorize, spendingByCategory, type CatOpts } from "@/lib/categories";
import { displayParty } from "@/lib/party";
import { moveDetails } from "@/lib/move-details";
import type { Movement } from "@/lib/flows";
import { getBudget } from "@/lib/budget-store";
import { CALENDAR, periodCfg, periodEnd, periodOf, periodRange, periodStart, type PeriodCfg } from "@/lib/period";

export const dynamic = "force-dynamic";

const eur = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" }).format(n);
const eur0 = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: "always" }).format(n);
const pct = (n: number) => new Intl.NumberFormat("it-IT", { style: "percent", maximumFractionDigits: 0 }).format(n);
const monthName = (ym: string) => new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("it-IT", { month: "long", year: "numeric", timeZone: "UTC" });
const shortDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("it-IT", { day: "numeric", month: "short", timeZone: "UTC" });
const daysBefore = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
};
const TAG: Partial<Record<Kind, string>> = { invest: "messo da parte", internal: "giroconto" };
const dayLong = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** Cosa dice la banca del movimento: si apre toccando la riga. */
function MoveInfoList({ m }: { m: Movement }) {
  const d = moveDetails(m);
  return (
    <dl className="tx-details">
      <dt>Quando</dt>
      <dd>
        {dayLong(d.date)}
        {d.time ? `, ore ${d.time}` : <span className="tx-dim"> · ora non indicata dalla banca</span>}
        {d.pending && <span className="tx-tag">in attesa</span>}
      </dd>
      {(d.booked || d.valueDate) && (
        <>
          <dt>Sul conto</dt>
          <dd>
            {d.booked && `contabilizzato il ${shortDate(d.booked)}`}
            {d.booked && d.valueDate && " · "}
            {d.valueDate && `valuta ${shortDate(d.valueDate)}`}
          </dd>
        </>
      )}
      <dt>Dove</dt>
      <dd>
        {d.place || d.address ? [d.address, d.place].filter(Boolean).join(", ") : <span className="tx-dim">non indicato dalla banca</span>}
        {d.mapQuery && (
          <>
            {" · "}
            <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(d.mapQuery)}`} target="_blank" rel="noopener noreferrer">
              mappa
            </a>
          </>
        )}
      </dd>
      <dt>Online?</dt>
      <dd>
        {d.channel === "online" ? <strong>Sì, online</strong> : d.channel === "store" || d.channel === "atm" ? <strong>No, {d.channelLabel.toLowerCase()}</strong> : d.channelLabel}
        {d.why && <span className="tx-dim"> · {d.why}</span>}
      </dd>
      {d.mcc && (
        <>
          <dt>Esercente</dt>
          <dd>{d.mcc}</dd>
        </>
      )}
      {d.card && (
        <>
          <dt>Carta</dt>
          <dd>•••• {d.card}</dd>
        </>
      )}
      {d.original && (
        <>
          <dt>Importo originale</dt>
          <dd>{d.original}</dd>
        </>
      )}
      <dt>Conto</dt>
      <dd>{m.account}</dd>
      {d.note && (
        <>
          <dt>Nota</dt>
          <dd>{d.note}</dd>
        </>
      )}
      <dt>Descrizione</dt>
      <dd className="tx-raw">
        {d.text}
        {d.code && <span className="tx-dim"> · {d.code}</span>}
      </dd>
      {!m.info && <dd className="tx-dim tx-wide">Gli altri dettagli (indirizzo, codice esercente, data dell’acquisto) arrivano alla prossima lettura dalla banca.</dd>}
    </dl>
  );
}

/** Entrate e uscite dai conti collegati: quanto risparmi davvero ogni mese e dove vanno i soldi. */
export default async function MovementsPage({ searchParams }: PageProps<"/movimenti">) {
  const sp = await searchParams;
  const period = typeof sp.periodo === "string" && /^\d{4}-\d{2}$/.test(sp.periodo) ? sp.periodo : "30";
  let data: MovementsResult | null = null;
  let cat: CatOpts = {};
  let hasBanks = false;
  let error: string | null = null;
  let p: PeriodCfg = CALENDAR;
  if (hasStore()) {
    try {
      hasBanks = (await listSessions()).length > 0;
      // Il mese dei conti (dal 1° o dal giorno scelto in Budget)
      p = periodCfg(await getBudget().catch(() => null));
      if (hasBanks) data = await loadMovements(psuHeadersFrom(await headers()));
      // Le rate dei prestiti si riconoscono dall'importo, qualunque sia la controparte
      cat = await loadCatOpts(await listDebts().catch(() => []));
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
  }

  const today = todayRome();
  const flows = data ? monthlyFlows(data.moves, p) : [];
  const avg = averageMonth(flows, periodOf(today, p));
  const since = daysBefore(today, 30);
  const top = data ? topSpending(data.moves, since) : [];
  const months = flows.map((f) => f.month).reverse().slice(0, 12);
  // Da quando parte lo storico: la banca dà 90-120 giorni, l'archivio tiene quello che è già stato letto
  const oldest = data?.moves.at(-1)?.date ?? null;
  const historyMonths = oldest ? Math.max(0, Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${oldest}T00:00:00Z`)) / (30.44 * 86_400_000))) : 0;
  const [catFrom, catTo] = period === "30" ? [since, today] : [periodStart(period, p), periodEnd(period, p)];
  const categories = data ? spendingByCategory(data.moves, catFrom, catTo, cat) : [];
  const catTotal = categories.reduce((t, c) => t + c.total, 0);
  // Confronto con il periodo prima: per il mese in corso lo stesso tratto del mese prima
  const prev = data ? previousPeriod(period, today, data.moves, p) : null;
  const changes = data && prev ? compareCategories(data.moves, catFrom, period === "30" ? today : catTo, prev, cat) : [];
  const beforeOf = new Map(changes.map((c) => [c.key, c.before]));
  const big = biggestChanges(changes);
  const totalBefore = changes.reduce((t, c) => t + c.before, 0);

  return (
    <main className="container">
      <Nav current="/movimenti" />
      <h1 className="page-title">Movimenti</h1>
      <p className="page-lead">Entrate e uscite dei conti collegati negli ultimi mesi. I giroconti tra i tuoi conti non contano; i bonifici verso broker, buoni e salvadanai contano come soldi messi da parte, non come spese.</p>

      {error && <div className="notice error">{error}</div>}
      {!hasBanks && !error && (
        <div className="card empty">
          <p>I movimenti arrivano dalle banche collegate.</p>
          <Link className="btn btn-primary" href="/connect">Collega una banca</Link>
        </div>
      )}
      {data && data.errors.length > 0 && (
        <div className="notice">
          Non letti: {data.errors.join("; ")}. Se il consenso è vecchio, ricollega la banca da <Link href="/connect">Collega banca</Link> per dare accesso ai movimenti.
        </div>
      )}

      {data && data.moves.length > 0 && oldest && (
        <p className="chart-note">
          Storico dal <strong>{new Date(`${oldest}T00:00:00Z`).toLocaleDateString("it-IT", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}</strong>
          {historyMonths >= 1 ? `, circa ${historyMonths} ${historyMonths === 1 ? "mese" : "mesi"}` : ""}.
          {historyMonths < 6 && (
            <> Per averne fino a 12, <Link href="/connect">ricollega la banca</Link>: subito dopo il collegamento Saldi le chiede tutto lo storico che concede e lo tiene.</>
          )}
        </p>
      )}

      {data && data.moves.length > 0 && (
        <>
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
                <span className="tile-sub">{avg.income > 0 ? `tasso di risparmio ${pct(avg.saved / avg.income)}` : "nessuna entrata"}</span>
              </div>
            </div>
          )}

          <section className="card chart-card">
            <div className="chart-title">Mese per mese</div>
            <p className="chart-note">
              {p.start > 1 && <>Ogni mese va dal {p.start} al {p.start - 1} del mese dopo e porta il nome del mese in cui finisce (lo cambi in <Link href="/budget#imposta">Budget</Link>). </>}
              Il mese in corso è parziale{flows.length > 1 ? " e il primo può esserlo" : ""}.
            </p>
            <FlowChart
              rows={flows
                .slice()
                .reverse()
                .map((f) => ({ key: f.month, label: monthName(f.month), income: f.income, spending: f.spending, invested: f.invested }))}
            />
            {avg && (
              <p className="chart-note" style={{ margin: "14px 0 0" }}>
                Con {eur0(Math.max(0, avg.saved))} al mese il simulatore in <Link href="/consigli">Verso il milione</Link> usa i tuoi numeri veri.
              </p>
            )}
          </section>

          <section className="card chart-card" id="categorie">
            <div className="chart-title">Spese per categoria</div>
            <nav className="periods" aria-label="Periodo">
              <Link className="period" href="/movimenti#categorie" aria-current={period === "30" ? "page" : undefined}>Ultimi 30 giorni</Link>
              {months.map((m) => (
                <Link key={m} className="period" href={`/movimenti?periodo=${m}#categorie`} aria-current={period === m ? "page" : undefined} title={periodRange(m, p) ?? undefined}>
                  {monthName(m)}
                </Link>
              ))}
            </nav>
            {period !== "30" && periodRange(period, p) && <p className="chart-note">Dal {periodRange(period, p)!.replace(" – ", " al ")}.</p>}
            {catTotal > 0 ? (
              <>
                <p className="chart-note">
                  Tocca una categoria per vedere le spese che contiene, e una spesa per spostarla in un’altra categoria. Quello che non riconosco finisce in Altro.{" "}
                  <Link href="/categorie">Le tue correzioni</Link>
                </p>
                {prev && (
                  <div className="compare-box">
                    <div>
                      In tutto <strong>{eur0(catTotal)}</strong> <Delta now={catTotal} before={totalBefore} good="down" suffix={prev.label} />
                    </div>
                    {(big.up.length > 0 || big.down.length > 0) && (
                      <div className="compare-lines">
                        {big.up.length > 0 && (
                          <span>
                            Di più: {big.up.map((c, i) => (
                              <span key={c.key}>
                                {i > 0 && ", "}
                                {c.label} <strong>+{eur0(c.delta)}</strong>
                              </span>
                            ))}
                          </span>
                        )}
                        {big.down.length > 0 && (
                          <span>
                            Di meno: {big.down[0].label} <strong>−{eur0(-big.down[0].delta)}</strong>
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                )}
                <PieChart
                  center={eur0(catTotal)}
                  parts={categories.map((c) => ({
                    key: c.key,
                    label: `${c.label} (${c.moves.length})`,
                    value: c.total,
                    color: c.color,
                    sub: prev ? <Delta now={c.total} before={beforeOf.get(c.key) ?? 0} good="down" /> : undefined,
                    detail: (
                      <div className="tx-list">
                        {c.moves.slice(0, 30).map((m) => (
                          <Link key={m.id} className="tx tx-link" href={`/categorie?p=${encodeURIComponent(m.party)}`} title="Cambia categoria">
                            <span className="tx-party">{m.party}</span>
                            <span className="tx-meta">{shortDate(m.date)}, {m.account} · cambia categoria</span>
                            <span className="tx-amount">{eur(m.amount)}</span>
                          </Link>
                        ))}
                      </div>
                    ),
                  }))}
                />
              </>
            ) : (
              <p className="chart-note" style={{ marginBottom: 0 }}>Nessuna spesa in questo periodo.</p>
            )}
          </section>

          {top.length > 0 && (
            <section className="card chart-card">
              <HoldingBars caption="Dove vanno i soldi, ultimi 30 giorni" rows={top.map((t) => ({ key: t.party, label: `${t.party}${t.count > 1 ? ` (${t.count})` : ""}`, value: t.total }))} slot={3} />
            </section>
          )}

          <section className="card chart-card">
            <div className="bank-head">
              <div className="chart-title">Ultimi movimenti</div>
              <a className="btn btn-ghost" href="/api/movements/export" download>Scarica CSV</a>
            </div>
            <p className="chart-note">Tocca un movimento per vedere giorno e ora, luogo e se è stato pagato online.</p>
            <div className="tx-list">
              {data.moves.slice(0, 40).map((m) => (
                <details key={m.id} className="tx-item">
                <summary className="tx">
                  <span className="tx-party">
                    {displayParty(m.party)}
                    {TAG[m.kind] && <span className="tx-tag">{TAG[m.kind]}</span>}
                  </span>
                  <span className="tx-meta">
                    {shortDate(m.date)}, {m.account}
                    {m.kind === "out" && m.currency === "EUR" && (
                      <>
                        {" · "}
                        <Link className="tx-cat" href={`/categorie?p=${encodeURIComponent(m.party)}`} title="Cambia categoria">
                          {CATEGORIES[categorize(m, cat)].label}
                        </Link>
                      </>
                    )}
                  </span>
                  <span className={`tx-amount${m.amount > 0 ? " in" : ""}`}>{m.amount > 0 ? "+" : ""}{eur(m.amount)}</span>
                </summary>
                <MoveInfoList m={m} />
                </details>
              ))}
            </div>
          </section>
        </>
      )}
      {data && data.moves.length === 0 && data.errors.length === 0 && <p className="chart-note">Nessun movimento negli ultimi mesi.</p>}
    </main>
  );
}
