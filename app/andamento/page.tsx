import Link from "next/link";
import { headers } from "next/headers";
import { after } from "next/server";
import { Nav } from "@/app/nav";
import { AllocationBar, HoldingBars, SplitChart } from "@/app/charts";
import { TrendChart } from "@/app/trend-chart";
import { Health } from "./health";
import { psuHeadersFrom } from "@/lib/data";
import { hasStore } from "@/lib/store";
import { loadOverview, type Overview } from "@/lib/overview";
import { loadIntraday, recordSnapshot, todayRome } from "@/lib/history";
import { debtOwed } from "@/lib/loan";

export const dynamic = "force-dynamic";

// Punti della giornata: uno ogni 5 minuti mentre Saldi è aperto, tenuti 35 giorni
const PERIODS = { "24h": { hours: 24, label: "Ultime 24 ore" }, "7g": { hours: 24 * 7, label: "7 giorni" }, "30g": { hours: 24 * 30, label: "30 giorni" } } as const;
type Period = keyof typeof PERIODS;

const eur = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" }).format(n);
const shortDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("it-IT", { day: "numeric", month: "short", timeZone: "UTC" });

function Tile({ label, value, sub, neg }: { label: string; value: number; sub?: string; neg?: boolean }) {
  return (
    <div className="tile">
      <span className="tile-label">{label}</span>
      <span className={`tile-value${neg ? " neg" : ""}`}>{eur(value)}</span>
      {sub && <span className="tile-sub">{sub}</span>}
    </div>
  );
}

/** Andamento di una voce dello storico, se ci sono almeno due giorni. */
function Trend({ title, note, points, slot }: { title: string; note: string; points: { date: string; value: number }[]; slot: 1 | 2 | 3 | 4 | "debt" }) {
  return (
    <section className="card chart-card">
      <div className="chart-title">{title}</div>
      {points.length >= 2 ? (
        <>
          <p className="chart-note">{note} dal {shortDate(points[0].date)}.</p>
          <TrendChart points={points} label={title} slot={slot} />
        </>
      ) : (
        <p className="chart-note" style={{ marginBottom: 0 }}>Serve almeno un altro giorno di storico.</p>
      )}
    </section>
  );
}

/** Come stai e come cambia: il voto della salute finanziaria, poi tutto nel tempo: patrimonio, liquidità, investito, debiti, le ultime ore e com'è fatto oggi quello che hai e che devi. */
export default async function TrendPage({ searchParams }: PageProps<"/andamento">) {
  const sp = await searchParams;
  const period: Period = typeof sp.periodo === "string" && sp.periodo in PERIODS ? (sp.periodo as Period) : "24h";

  if (!hasStore()) {
    return (
      <main className="container">
        <Nav current="/andamento" />
        <div className="notice">Storage non configurato.</div>
      </main>
    );
  }

  let o: Overview;
  try {
    o = await loadOverview(psuHeadersFrom(await headers()));
  } catch (e) {
    return (
      <main className="container">
        <Nav current="/andamento" />
        <div className="notice error">{e instanceof Error ? e.message : String(e)}</div>
      </main>
    );
  }
  const intraday = await loadIntraday(PERIODS[period].hours).catch(() => []);
  const t = o.totals;
  const assets = Math.max(0, t.cash) + t.holdings + t.bonds + t.beni + t.pension;
  const liabilities = t.cards + t.debts;
  const owed = [
    ...o.debts.map((d) => ({ key: `d-${d.id}`, label: d.name, value: debtOwed(d, todayRome()) })),
    ...o.cards.map((c) => ({ key: `c-${c.id}`, label: `Carta ${c.name}`, value: c.balance })),
  ];
  const snap = o.today;
  if (snap) after(() => recordSnapshot(snap));
  const days = o.days;
  const series = (f: (s: (typeof days)[number]) => number) => days.map((s) => ({ date: s.date, value: f(s) }));
  const cashPoints = intraday.map((p) => ({ date: p.at, value: p.cash }));
  const netPoints = intraday.map((p) => ({ date: p.at, value: p.total }));

  return (
    <main className="container">
      <Nav current="/andamento" />
      <h1 className="page-title">Andamento</h1>
      <p className="page-lead">Come stai oggi, da 1 a 10, e come cambiano nel tempo quello che hai e quello che devi.</p>
      <nav className="periods" aria-label="In questa pagina">
        <a className="period" href="#salute">Salute</a>
        <a className="period" href="#patrimonio">Patrimonio</a>
        <a className="period" href="#oggi">Ore</a>
        <a className="period" href="#voci">Voci</a>
      </nav>

      <Health o={o} ok={sp.ok === "1"} formError={typeof sp.error === "string" ? sp.error : null} />

      <h2 className="section-head" id="patrimonio">Patrimonio</h2>
      {o.failed > 0 && <div className="notice">{o.failed} conti non letti: esclusi dai grafici.</div>}

      <div className="tiles">
        <Tile label="Patrimonio netto" value={t.net} neg={t.net < 0} sub="come in Panoramica" />
        <Tile label="Con i beni" value={t.netWithBeni} neg={t.netWithBeni < 0} sub={`+ ${eur(t.beni)} di beni`} />
        <Tile label="Cosa possiedi" value={assets} sub={t.pension > 0 ? "liquidità, investimenti, beni, pensione" : "liquidità, investimenti, beni"} />
        <Tile label="Cosa devi" value={-liabilities} neg={liabilities > 0} sub="debiti e carte" />
      </div>

      <Trend title="Patrimonio netto" note="Una fotografia al giorno" points={series((s) => s.total)} slot={1} />

      <h2 className="section-head" id="oggi">Le ultime ore</h2>
      <nav className="periods" aria-label="Periodo">
        {(Object.keys(PERIODS) as Period[]).map((p) => (
          <Link key={p} className="period" href={p === "24h" ? "/andamento#oggi" : `/andamento?periodo=${p}#oggi`} aria-current={p === period ? "page" : undefined}>
            {PERIODS[p].label}
          </Link>
        ))}
      </nav>
      {cashPoints.length >= 2 ? (
        <div className="duo">
          <section className="card chart-card">
            <div className="chart-title">Sui conti</div>
            <p className="chart-note">Un punto ogni 5 minuti mentre Saldi è aperto, più quello del controllo serale.</p>
            <TrendChart points={cashPoints} label="Sui conti" />
          </section>
          <section className="card chart-card">
            <div className="chart-title">Patrimonio netto</div>
            <p className="chart-note">Con gli investimenti ai prezzi del momento, già tolti carte e debiti.</p>
            <TrendChart points={netPoints} label="Patrimonio netto" slot={2} />
          </section>
        </div>
      ) : (
        <section className="card chart-card">
          <p className="chart-note" style={{ marginBottom: 0 }}>
            Mentre Saldi è aperto salva un punto ogni 5 minuti: lascia la Panoramica aperta e qui compare l’andamento.
          </p>
        </section>
      )}

      <h2 className="section-head">Giorno per giorno</h2>
      <div className="duo">
        <Trend title="Liquidità" note="Conti e contanti" points={series((s) => s.cash)} slot={1} />
        <Trend title="Investito" note="ETF, crypto e buoni" points={series((s) => s.invested)} slot={2} />
      </div>
      <Trend title="Debiti e carte" note="Quanto devi" points={series((s) => (s.debts ?? 0) + s.cards)} slot="debt" />
      {t.cash + t.invested > 0 && (
        <section className="card chart-card">
          <div className="chart-title">Investito e liquido</div>
          <SplitChart cash={t.cash} etf={t.holdings} bonds={t.bonds} />
          {days.length >= 2 && (
            <div className="split-sub">
              <p className="chart-note">Quota investita giorno per giorno.</p>
              <TrendChart
                points={days
                  .filter((s) => s.cash + s.invested > 0)
                  .map((s) => ({ date: s.date, value: Math.max(0, s.invested) / (Math.max(0, s.cash) + Math.max(0, s.invested)) }))}
                unit="pct"
                label="Quota investita"
                slot={2}
              />
            </div>
          )}
        </section>
      )}

      <h2 className="section-head" id="voci">Oggi, voce per voce</h2>
      <section className="card chart-card">
        <div className="chart-title">Cosa possiedi</div>
        <p className="chart-note">Ogni voce ha lo stesso colore in tutta l’app. Il dettaglio di ognuna è nella sua pagina, in Patrimonio e Futuro.</p>
        <AllocationBar
          parts={[
            { key: "cash", label: "Liquidità", value: t.cash, slot: 1 },
            { key: "etf", label: "ETF e crypto", value: t.holdings, slot: 2 },
            { key: "bfp", label: "Buoni postali", value: t.bonds, slot: 3 },
            { key: "beni", label: "Beni", value: t.beni, slot: 4 },
            { key: "pensione", label: "Fondo pensione", value: t.pension, slot: 5 },
          ]}
        />
      </section>

      {owed.some((r) => r.value > 0) && (
        <section className="card chart-card">
          <HoldingBars caption={`Cosa devi: ${eur(liabilities)}`} rows={owed} debt />
          {assets > 0 && (
            <p className="chart-note" style={{ margin: "12px 0 0" }}>
              I debiti valgono il {new Intl.NumberFormat("it-IT", { style: "percent", maximumFractionDigits: 0 }).format(liabilities / assets)} di
              quello che possiedi{t.cash > 0 ? `; la liquidità ne copre il ${new Intl.NumberFormat("it-IT", { style: "percent", maximumFractionDigits: 0 }).format(Math.min(1, t.cash / liabilities))}` : ""}.
            </p>
          )}
        </section>
      )}
    </main>
  );
}
