import Link from "next/link";
import { headers } from "next/headers";
import { Nav } from "@/app/nav";
import { TrendChart } from "@/app/trend-chart";
import { psuHeadersFrom } from "@/lib/data";
import { hasStore, listSessions } from "@/lib/store";
import { ASSET_CLASSES, byInstrument, loadPortfolio, type HoldingView } from "@/lib/portfolio";
import { loadBonds, type BondView } from "@/lib/bonds";
import { loadHistory, todayRome, type Snapshot } from "@/lib/history";
import { loadMovements } from "@/lib/transactions";
import { completeMonths } from "@/lib/budget";
import { annualized, groupPerformance, performance, summarize, typeColor, yearsBetween, type InvRow } from "@/lib/investments";
import { CountUp } from "@/app/count-up";
import type { Movement } from "@/lib/flows";

export const dynamic = "force-dynamic";

const eur = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" }).format(n);
const eur0 = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: "always" }).format(n);
const signed = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always", signDisplay: "always" }).format(n);
const pct = (n: number) => new Intl.NumberFormat("it-IT", { style: "percent", maximumFractionDigits: 1 }).format(n);
const pctSigned = (n: number) => new Intl.NumberFormat("it-IT", { style: "percent", maximumFractionDigits: 1, signDisplay: "always" }).format(n);
const monthName = (ym: string) => new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("it-IT", { month: "long", year: "numeric", timeZone: "UTC" });

function Gain({ gain, cost }: { gain: number | null; cost: number | null }) {
  if (gain === null || !cost) return null;
  return (
    <span className={`gain ${gain >= 0 ? "up" : "down"}`}>
      {signed(gain)} ({pctSigned(gain / cost)})
    </span>
  );
}

/** Tutti gli investimenti in una pagina di sola lettura: quanto valgono, quanto rendono, dove sono. */
export default async function InvestmentsPage() {
  let holdings: HoldingView[] = [];
  let bonds: BondView[] = [];
  let history: Snapshot[] = [];
  let moves: Movement[] = [];
  let error: string | null = null;
  if (hasStore()) {
    const psu = psuHeadersFrom(await headers());
    const [p, b, h, m] = await Promise.allSettled([
      loadPortfolio(),
      loadBonds(),
      loadHistory(),
      // Versamenti dai movimenti: cache di 6 ore, la banca si legge solo se è scaduta
      listSessions().then((s) => (s.length ? loadMovements(psu).then((r) => r.moves) : [])),
    ]);
    if (p.status === "fulfilled") holdings = p.value;
    else error = p.reason instanceof Error ? p.reason.message : String(p.reason);
    if (b.status === "fulfilled") bonds = b.value;
    if (h.status === "fulfilled") history = h.value;
    if (m.status === "fulfilled") moves = m.value;
  }

  const clsOf = new Map(holdings.map((h) => [h.id, h.cls]));
  const missing = new Set(holdings.filter((h) => h.value === null).map((h) => h.id));
  const rows: InvRow[] = [
    ...byInstrument(holdings).map((i) => ({
      key: `h-${i.id}`,
      name: i.name,
      type: ASSET_CLASSES[clsOf.get(i.id) ?? "altro"],
      where: i.brokers.join(" e "),
      value: missing.has(i.id) && i.value === 0 ? null : i.value,
      cost: i.cost,
      brokers: [...new Set(i.brokers)],
    })),
    ...bonds.map((b) => ({
      key: `b-${b.id}`,
      name: b.name,
      type: "Buoni postali",
      where: `dal ${new Date(`${b.subscribedAt}T00:00:00Z`).toLocaleDateString("it-IT", { month: "short", year: "numeric", timeZone: "UTC" })}${b.valueSource === "stima" || b.valueSource === "scadenza" ? ", valore stimato" : ""}${b.looksLikeMaturity ? ", valore a scadenza?" : ""}${b.matured ? ", scaduto" : ""}`,
      value: b.value,
      cost: b.capital,
      brokers: ["Poste"],
      since: b.subscribedAt,
    })),
  ].sort((a, b) => (b.value ?? 0) - (a.value ?? 0));
  const s = summarize(rows);
  const today = todayRome();
  const perf = performance(rows);
  const perfMax = Math.max(0.01, ...perf.map((r) => Math.abs(r.pct)));
  const byType = new Map(groupPerformance(rows, (r) => [r.type]).map((g) => [g.key, g]));
  const byBroker = groupPerformance(rows, (r) => r.brokers ?? []).filter((g) => g.value > 0);
  const yearly = (r: InvRow) => (r.since && r.value !== null && r.cost ? annualized(r.value, r.cost, yearsBetween(r.since, today)) : null);
  // Guadagno nel tempo: dalle fotografie giornaliere che lo hanno (salvato da dicembre 2026)
  const gainPoints = history.filter((d) => d.invGain !== undefined).map((d) => ({ date: d.date, value: d.invGain! }));

  // Andamento: valore investito dello storico giornaliero
  const points = history.filter((d) => d.invested > 0).map((d) => ({ date: d.date, value: d.invested }));
  // Versamenti: bonifici verso broker e buoni (i movimenti "messo da parte"), per mese
  const month = today.slice(0, 7);
  const months = [...completeMonths(moves, month).slice(-3), month];
  const deposits = months.map((m) => ({
    month: m,
    total: moves.filter((x) => x.kind === "invest" && !x.toOwn && x.currency === "EUR" && x.date.slice(0, 7) === m).reduce((t, x) => t - x.amount, 0),
  }));
  const depositedFull = deposits.slice(0, -1);
  const avgDeposit = depositedFull.length ? depositedFull.reduce((t, d) => t + d.total, 0) / depositedFull.length : null;

  return (
    <main className="container">
      <Nav current="/investimenti" />
      <h1 className="page-title">Investimenti</h1>
      <p className="page-lead">
        ETF, azioni, crypto e buoni postali in un colpo d’occhio: quanto valgono, quanto rendono, dove sono. Per aggiungere o cambiare una posizione vai in{" "}
        <Link href="/portfolio">Portafoglio</Link> o <Link href="/buoni">Buoni postali</Link>.
      </p>

      {error && <div className="notice error">{error}</div>}

      {rows.length === 0 ? (
        !error && (
          <div className="card empty">
            <p>Nessun investimento registrato.</p>
            <Link className="btn btn-primary" href="/portfolio">Aggiungi una posizione</Link>
          </div>
        )
      ) : (
        <>
          <section className="hero" aria-labelledby="inv-label">
            <span id="inv-label" className="hero-label">Valore oggi</span>
            <div className="hero-value">
              <CountUp value={s.value} />
            </div>
            <div className="hero-chips">
              {s.gain !== null && s.cost !== null && (
                <span className="chip">
                  <Gain gain={s.gain} cost={s.cost} /> <span className="inv-muted">su {eur0(s.cost)}</span>
                </span>
              )}
              <span className="chip">{rows.length} {rows.length === 1 ? "posizione" : "posizioni"}</span>
              {avgDeposit !== null && avgDeposit > 0 && <span className="chip">versi {eur0(avgDeposit)} al mese</span>}
            </div>
            {s.partial && <p className="inv-muted inv-small" style={{ margin: "8px 0 0" }}>Il guadagno conta solo le posizioni con prezzo di carico.</p>}
          </section>

          {/* Le posizioni, una volta sola: valore, guadagno e la barra di quanto rende */}
          <section className="card chart-card" aria-labelledby="pos-title">
            <div className="chart-title" id="pos-title">Le posizioni</div>
            <p className="chart-note">Dalla più grande. La barra è il guadagno o la perdita su quanto hai versato.</p>
            <div className={`perf pos-list${perf.every((r) => r.gain >= 0) ? " one-side" : perf.every((r) => r.gain < 0) ? " one-side all-down" : ""}`}>
              {rows.map((r, i) => {
                const g = r.value !== null && r.cost ? r.value / r.cost - 1 : null;
                return (
                  <div key={r.key} className="pos-row" style={{ ["--r" as string]: i }}>
                    <span className={`swatch c${typeColor(r.type)}`} aria-hidden />
                    <span className="inv-main">
                      <span className="inv-name">{r.name}</span>
                      <span className="inv-meta">
                        {r.type} · {r.where}
                        {yearly(r) !== null && <> · {pct(yearly(r)!)} l’anno</>}
                      </span>
                    </span>
                    <span className="inv-figs">
                      {r.value === null ? <span className="inv-muted">prezzo non disponibile</span> : <span className="amount">{eur(r.value)}</span>}
                      {r.value !== null && r.cost !== null ? <Gain gain={r.value - r.cost} cost={r.cost} /> : r.value !== null && <span className="inv-muted inv-small">senza prezzo di carico</span>}
                    </span>
                    {g !== null && (
                      <span className="perf-track pos-track" aria-hidden>
                        <span className={`perf-bar ${g >= 0 ? "up" : "down"}`} style={{ ["--w" as string]: Math.abs(g) / perfMax }} />
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {s.byType.length > 0 && (
            <section className="card chart-card" aria-labelledby="where-title">
              <div className="chart-title" id="where-title">Dove sono</div>
              <div className="where-grid">
                <div>
                  <div className="where-head">Per tipo</div>
                  <div className="alloc-bar" role="img" aria-label={s.byType.map((t) => `${t.type} ${pct(t.value / s.value)}`).join(", ")}>
                    {s.byType.map((t) => (
                      <span key={t.type} className={`alloc-seg c${t.color}`} style={{ flexGrow: t.value / s.value }} title={`${t.type}: ${eur(t.value)}`} />
                    ))}
                  </div>
                  <div className="alloc-legend">
                    {s.byType.map((t) => (
                      <div key={t.type} className="alloc-item">
                        <span className={`swatch c${t.color}`} aria-hidden />
                        <span className="alloc-label">{t.type}</span>
                        <span className="alloc-pct">{pct(t.value / s.value)}</span>
                        <span className="alloc-value">
                          {eur0(t.value)}
                          {byType.get(t.type)?.pct != null && (
                            <span className={`gain ${byType.get(t.type)!.gain! >= 0 ? "up" : "down"} alloc-gain`}>{pctSigned(byType.get(t.type)!.pct!)}</span>
                          )}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
                {byBroker.length > 1 && (
                  <div>
                    <div className="where-head">Per broker</div>
                    <div className="alloc-legend">
                      {byBroker.map((g) => (
                        <div key={g.key} className="alloc-item">
                          <span className="swatch" style={{ background: "var(--muted)" }} aria-hidden />
                          <span className="alloc-label">
                            {g.key} <span className="inv-muted inv-small">· {g.count} {g.count === 1 ? "posizione" : "posizioni"}</span>
                          </span>
                          <span className="alloc-pct">{pct(g.value / s.value)}</span>
                          <span className="alloc-value">
                            {eur0(g.value)}
                            {g.pct != null && <span className={`gain ${g.gain! >= 0 ? "up" : "down"} alloc-gain`}>{pctSigned(g.pct)}</span>}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </section>
          )}

          {gainPoints.length >= 2 && (
            <section className="card chart-card">
              <div className="chart-title">Guadagno nel tempo</div>
              <p className="chart-note">
                Quanto guadagni (o perdi) sugli investimenti giorno per giorno, senza i versamenti: sale solo quando rendono. Dal{" "}
                {new Date(`${gainPoints[0].date}T00:00:00Z`).toLocaleDateString("it-IT", { day: "numeric", month: "short", timeZone: "UTC" })}:{" "}
                <strong>{signed(gainPoints.at(-1)!.value - gainPoints[0].value)}</strong>.
              </p>
              <TrendChart points={gainPoints} label="Guadagno sugli investimenti" slot={gainPoints.at(-1)!.value >= 0 ? 1 : "debt"} />
            </section>
          )}

          {points.length >= 2 && (
            <section className="card chart-card">
              <div className="chart-title">Andamento</div>
              <p className="chart-note">
                Valore investito giorno per giorno: sale anche quando versi, non solo quando rende.{gainPoints.length < 2 && " Da ora Saldi salva ogni giorno anche il guadagno: tra qualche giorno qui sopra vedrai solo il rendimento."} Dal {new Date(`${points[0].date}T00:00:00Z`).toLocaleDateString("it-IT", { day: "numeric", month: "short", timeZone: "UTC" })}:{" "}
                <strong>{signed(points.at(-1)!.value - points[0].value)}</strong>.
              </p>
              <TrendChart points={points} label="Valore investito" slot={2} />
            </section>
          )}

          {deposits.some((d) => d.total > 0) && (
            <section className="card chart-card">
              <div className="chart-title">Versamenti</div>
              <p className="chart-note">
                Bonifici verso broker e buoni dai conti collegati{avgDeposit !== null ? <>: in media <strong>{eur0(avgDeposit)} al mese</strong></> : ""}.
              </p>
              <div className="inv-list">
                {deposits
                  .slice()
                  .reverse()
                  .map((d) => (
                    <div key={d.month} className="inv-dep">
                      <span className="inv-name">
                        <span style={{ textTransform: "capitalize", display: "inline-block" }}>{monthName(d.month)}</span>
                        {d.month === month && <span className="inv-muted"> (finora)</span>}
                      </span>
                      <span className="amount">{eur(d.total)}</span>
                    </div>
                  ))}
              </div>
            </section>
          )}
        </>
      )}
    </main>
  );
}
