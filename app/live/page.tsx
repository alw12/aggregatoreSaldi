import Link from "next/link";
import { headers } from "next/headers";
import { after } from "next/server";
import { Nav } from "@/app/nav";
import { AutoRefresh } from "@/app/auto-refresh";
import { TrendChart } from "@/app/trend-chart";
import { psuHeadersFrom } from "@/lib/data";
import { hasStore } from "@/lib/store";
import { loadOverview, type Overview } from "@/lib/overview";
import { loadIntraday, recordSnapshot } from "@/lib/history";
import { displayParty } from "@/lib/party";

export const dynamic = "force-dynamic";

const EVERY_MS = 60_000;
const PERIODS = { "24h": { hours: 24, label: "Ultime 24 ore" }, "7g": { hours: 24 * 7, label: "7 giorni" }, "30g": { hours: 24 * 30, label: "30 giorni" } } as const;
type Period = keyof typeof PERIODS;

const eur = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" }).format(n);
const eur0 = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: "always" }).format(n);
const clock = (iso: string, seconds = false) =>
  new Date(iso).toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit", ...(seconds ? { second: "2-digit" } : {}), timeZone: "Europe/Rome" });
const romeDay = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome" }).format(new Date(iso));
/** "14:05" se è oggi, "1 dic 14:05" altrimenti. */
const readAt = (iso: string, now: string) =>
  romeDay(iso) === romeDay(now)
    ? clock(iso)
    : new Date(iso).toLocaleString("it-IT", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Rome" });
const shortDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("it-IT", { day: "numeric", month: "short", timeZone: "UTC" });

/** Linea minima dell'ultimo mese di un conto, dalle fotografie giornaliere. */
function Spark({ values }: { values: number[] }) {
  if (values.length < 2) return <span className="spark spark-empty" aria-hidden />;
  const W = 72;
  const H = 22;
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const span = hi - lo || 1;
  const d = values.map((v, i) => `${i ? "L" : "M"}${((i / (values.length - 1)) * W).toFixed(1)},${(H - 2 - ((v - lo) / span) * (H - 4)).toFixed(1)}`).join("");
  return (
    <svg className="spark" width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden>
      <path d={d} />
    </svg>
  );
}

function Tile({ label, value, sub, neg }: { label: string; value: string; sub?: string; neg?: boolean }) {
  return (
    <div className="tile">
      <span className="tile-label">{label}</span>
      <span className={`tile-value${neg ? " neg" : ""}`}>{value}</span>
      {sub && <span className="tile-sub">{sub}</span>}
    </div>
  );
}

/** Dashboard che si aggiorna da sola ogni minuto mentre è aperta: saldi, andamento della giornata, ultimi movimenti. */
export default async function LivePage({ searchParams }: PageProps<"/live">) {
  const sp = await searchParams;
  const period: Period = typeof sp.periodo === "string" && sp.periodo in PERIODS ? (sp.periodo as Period) : "24h";

  if (!hasStore()) {
    return (
      <main className="container">
        <Nav current="/live" />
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
        <Nav current="/live" />
        <AutoRefresh pending={false} everyMs={EVERY_MS} />
        <div className="notice error">{e instanceof Error ? e.message : String(e)}</div>
      </main>
    );
  }

  const snap = o.today;
  if (snap) after(() => recordSnapshot(snap));
  const intraday = await loadIntraday(PERIODS[period].hours).catch(() => []);

  const now = new Date().toISOString();
  const t = o.totals;
  const owed = t.cards + t.debts;
  const cashPoints = intraday.map((p) => ({ date: p.at, value: p.cash }));
  const netPoints = intraday.map((p) => ({ date: p.at, value: p.total }));

  // Ultimo mese di ogni conto dalle fotografie giornaliere
  const recent = o.days.slice(-30);
  const sparkOf = (id: string) => recent.flatMap((s) => s.accounts?.filter((a) => a.id === id).map((a) => a.amount) ?? []);
  const accounts = [
    ...o.banks.flatMap((b) =>
      b.accounts.map((a) => ({
        id: a.uid,
        name: a.label,
        where: b.bank,
        amount: a.amount,
        currency: a.currency,
        error: a.error,
        at: a.manualAt ?? a.staleAt ?? b.fetchedAt,
        how: a.manualAt ? "a mano" : a.staleAt ? "banca non raggiungibile" : "dalla banca",
      })),
    ),
    ...o.manual.map((a) => ({
      id: `m:${a.id}`,
      name: a.name,
      where: "Conto manuale",
      amount: a.amount as number | null,
      currency: a.currency,
      error: undefined,
      at: a.updatedAt,
      how: "a mano",
    })),
  ].sort((a, b) => (b.amount ?? -Infinity) - (a.amount ?? -Infinity));
  const lastMoves = o.moves.slice(0, 8);

  return (
    <main className="container">
      <Nav current="/live" />
      <AutoRefresh pending={o.refreshing} everyMs={EVERY_MS} />

      <h1 className="page-title">Live</h1>
      <p className="page-lead live-status">
        <span className="live-dot" aria-hidden /> Aggiornata alle {clock(now, true)}, si aggiorna da sola ogni minuto.{" "}
        {o.refreshing
          ? "Rilettura delle banche in corso…"
          : o.oldestFetch
            ? `Banche lette alle ${readAt(o.oldestFetch, now)}: si rileggono al massimo ogni 5 minuti.`
            : null}
      </p>

      {o.failed > 0 && <div className="notice">{o.failed} {o.failed === 1 ? "conto non letto, escluso" : "conti non letti, esclusi"} dai totali.</div>}

      <div className="tiles">
        <Tile label="Sui conti" value={eur(t.cash)} neg={t.cash < 0} sub={`${o.accountsCount} ${o.accountsCount === 1 ? "conto" : "conti"}`} />
        <Tile label="Patrimonio netto" value={eur(t.net)} neg={t.net < 0} sub="già al netto di carte e debiti" />
        <Tile label="Investito" value={eur0(t.invested)} sub="ETF, crypto e buoni" />
        <Tile label="Da pagare" value={eur0(owed > 0 ? -owed : 0)} neg={owed > 0} sub="carte e debiti" />
      </div>

      <nav className="periods" aria-label="Periodo dei grafici">
        {(Object.keys(PERIODS) as Period[]).map((p) => (
          <Link key={p} className="period" href={p === "24h" ? "/live" : `/live?periodo=${p}`} aria-current={p === period ? "page" : undefined}>
            {PERIODS[p].label}
          </Link>
        ))}
      </nav>
      {cashPoints.length >= 2 ? (
        <div className="duo">
          <section className="card chart-card">
            <div className="chart-title">Sui conti</div>
            <p className="chart-note">Un punto ogni 5 minuti mentre Saldi è aperto, più quello del job serale.</p>
            <TrendChart points={cashPoints} label="Sui conti" />
          </section>
          <section className="card chart-card">
            <div className="chart-title">Patrimonio netto</div>
            <p className="chart-note">Con investimenti ai prezzi del momento, già tolti carte e debiti.</p>
            <TrendChart points={netPoints} label="Patrimonio netto" slot={2} />
          </section>
        </div>
      ) : (
        <section className="card chart-card">
          <p className="chart-note" style={{ marginBottom: 0 }}>
            Da adesso Saldi salva un punto ogni 5 minuti mentre è aperto: lascia questa pagina aperta e qui compare l’andamento.
          </p>
        </section>
      )}

      <h2 className="section-head">Conto per conto</h2>
      <section className="card bank">
        {accounts.map((a) => (
          <div key={a.id} className="account live-account">
            <div>
              <div className="account-label">{a.name}</div>
              <div className="account-iban">
                {a.where}
                {a.at && <> · {a.how} {readAt(a.at, now)}</>}
              </div>
            </div>
            <Spark values={sparkOf(a.id)} />
            {a.amount !== null ? (
              <div className={`amount${a.amount < 0 ? " neg" : ""}`}>
                {new Intl.NumberFormat("it-IT", { style: "currency", currency: a.currency, useGrouping: "always" }).format(a.amount)}
              </div>
            ) : (
              <div className="err">{a.error}</div>
            )}
          </div>
        ))}
        {accounts.length === 0 && <p className="chart-note">Nessun conto. <Link href="/connect">Collega una banca</Link>.</p>}
      </section>
      {accounts.length > 0 && <p className="chart-note">La linea accanto a ogni conto è l’ultimo mese, un punto al giorno.</p>}

      {lastMoves.length > 0 && (
        <>
          <h2 className="section-head">Ultimi movimenti</h2>
          <section className="card">
            <div className="tx-list">
              {lastMoves.map((m) => (
                <div key={m.id} className="tx">
                  <span className="tx-party">{displayParty(m.party)}</span>
                  <span className="tx-meta">
                    {shortDate(m.date)}, {m.account}
                    {m.info?.pending ? " · in attesa" : ""}
                  </span>
                  <span className={`tx-amount${m.amount > 0 ? " in" : ""}`}>{eur(m.amount)}</span>
                </div>
              ))}
            </div>
          </section>
          <p className="chart-note">
            Tutti i movimenti in <Link href="/movimenti">Movimenti</Link>.
          </p>
        </>
      )}
    </main>
  );
}
