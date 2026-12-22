import Link from "next/link";
import { Nav } from "@/app/nav";
import { AddFold } from "@/app/add-fold";
import {
  ASSET_CLASSES,
  BROKERS,
  DEFAULT_BROKER,
  byInstrument,
  isBroker,
  loadPortfolio,
  type AssetClass,
  type HoldingView,
} from "@/lib/portfolio";
import { tickerOf } from "@/lib/screen-view";
import { GainPill, HeroCard, RowFold, StackBar } from "@/app/screen-ui";
import { headers } from "next/headers";
import { CountUp } from "@/app/count-up";
import { TrendChart } from "@/app/trend-chart";
import { psuHeadersFrom } from "@/lib/data";
import { hasStore, listSessions } from "@/lib/store";
import { loadBonds, type BondView } from "@/lib/bonds";
import { loadHistory, todayRome, type Snapshot } from "@/lib/history";
import { loadMovements } from "@/lib/transactions";
import { completeMonths } from "@/lib/budget";
import { annualized, groupPerformance, performance, summarize, typeColor, yearsBetween, type InvRow } from "@/lib/investments";
import type { Movement } from "@/lib/flows";
import type { CSSProperties } from "react";
import { ImportForm } from "./import-form";

export const dynamic = "force-dynamic";

const eur = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" }).format(n);
const num = (n: number) => new Intl.NumberFormat("it-IT", { maximumFractionDigits: 6 }).format(n);
const eur0 = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: "always" }).format(n);
const pct1 = (n: number) => new Intl.NumberFormat("it-IT", { style: "percent", maximumFractionDigits: 1 }).format(n);
const pctSigned = (n: number) => new Intl.NumberFormat("it-IT", { style: "percent", maximumFractionDigits: 1, signDisplay: "always" }).format(n);
const monthName = (ym: string) => new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("it-IT", { month: "long", year: "numeric", timeZone: "UTC" });
const signed = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always", signDisplay: "always" }).format(n);
const it = (n: number | null | undefined) => (n != null ? String(n).replace(".", ",") : undefined);

/** Un colore per tipo di investimento: lo stesso nella posizione, nella barra divisa e nei buoni. */
const colorOf = (cls: AssetClass) => `var(--c${typeColor(ASSET_CLASSES[cls])})`;

/** Quanto rende una posizione su quanto hai versato: a destra il guadagno, a sinistra la perdita. */
function PerfBar({ gain, cost, max }: { gain: number | null; cost: number | null; max: number }) {
  if (gain === null || !cost) return null;
  return (
    <span className="perf-track pos-track" aria-hidden>
      <span className={`perf-bar ${gain >= 0 ? "up" : "down"}`} style={{ "--w": Math.abs(gain / cost) / max } as CSSProperties} />
    </span>
  );
}

/** Totali di un gruppo; costo e guadagno solo sulle posizioni con prezzo di carico. */
function totals(list: HoldingView[]) {
  const value = list.reduce((s, h) => s + (h.value ?? 0), 0);
  const withCost = list.filter((h) => h.cost !== null && h.value !== null);
  const cost = withCost.reduce((s, h) => s + (h.cost ?? 0), 0);
  const gain = withCost.reduce((s, h) => s + (h.gain ?? 0), 0);
  return { value, cost: withCost.length ? cost : null, gain: withCost.length ? gain : null, partial: withCost.length < list.length };
}

const editKey = (h: Pick<HoldingView, "broker" | "id">) => `${h.broker}:${h.id}`;

/** Tutti gli investimenti: valore e guadagno, le posizioni da aprire e cambiare, dove sono e come sono andati nel tempo. */
export default async function PortfolioPage({ searchParams }: PageProps<"/portfolio">) {
  const sp = await searchParams;
  const error = typeof sp.error === "string" ? sp.error : null;
  const warning = typeof sp.warning === "string" ? sp.warning : null;
  // "vedi" filtra la lista per broker; "broker" è quello dell'ultimo salvataggio, per il modulo
  const only = isBroker(sp.vedi) ? sp.vedi : null;
  const editId = typeof sp.edit === "string" ? sp.edit : null;

  let holdings: HoldingView[] = [];
  let bonds: BondView[] = [];
  let history: Snapshot[] = [];
  let moves: Movement[] = [];
  let loadError: string | null = null;
  if (hasStore()) {
    const psu = psuHeadersFrom(await headers());
    const [p, b, h, m] = await Promise.allSettled([
      loadPortfolio(),
      loadBonds(),
      loadHistory(),
      // Versamenti dai movimenti: cache di 6 ore, la banca si legge solo se è scaduta
      listSessions().then((x) => (x.length ? loadMovements(psu).then((r) => r.moves) : [])),
    ]);
    if (p.status === "fulfilled") holdings = p.value;
    else loadError = p.reason instanceof Error ? p.reason.message : String(p.reason);
    if (b.status === "fulfilled") bonds = b.value;
    if (h.status === "fulfilled") history = h.value;
    if (m.status === "fulfilled") moves = m.value;
  }
  const editing = editId ? holdings.find((h) => editKey(h) === editId) ?? null : null;
  const lastBroker = editing?.broker ?? only ?? (isBroker(sp.broker) ? sp.broker : DEFAULT_BROKER);
  const all = totals(holdings);
  const used = BROKERS.filter((b) => holdings.some((h) => h.broker === b));
  // Un riquadro per broker; senza posizioni si mostra solo quello predefinito, per l'invito ad aggiungere
  const groups = BROKERS.map((broker) => ({ broker, items: holdings.filter((h) => h.broker === broker) }))
    .filter((g) => g.items.length > 0 || (holdings.length === 0 && g.broker === DEFAULT_BROKER))
    .filter((g) => !only || g.broker === only);
  const multi = used.length > 1;
  const instruments = byInstrument(holdings);
  // Lo stesso strumento su più broker: nel dettaglio una nota con gli altri broker e il totale
  const shared = new Map(instruments.filter((i) => new Set(i.brokers).size > 1).map((i) => [i.id, i]));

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
  // Quanto rende ogni posizione, con la stessa scala per tutte: la barra sotto al nome
  const perf = performance([
    ...holdings.map((h): InvRow => ({ key: editKey(h), name: h.name, type: "", where: h.broker, value: h.value, cost: h.cost })),
    ...rows.filter((r) => r.key.startsWith("b-")),
  ]);
  const perfMax = Math.max(0.01, ...perf.map((r) => Math.abs(r.pct)));
  const side = perf.every((r) => r.gain >= 0) ? " one-side" : perf.every((r) => r.gain < 0) ? " one-side all-down" : "";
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
  const bondRows = rows.filter((r) => r.key.startsWith("b-"));
  const bondTotals = summarize(bondRows);
  const deposits = months.map((m) => ({
    month: m,
    total: moves.filter((x) => x.kind === "invest" && !x.toOwn && x.currency === "EUR" && x.date.slice(0, 7) === m).reduce((t, x) => t - x.amount, 0),
  }));
  const depositedFull = deposits.slice(0, -1);
  const avgDeposit = depositedFull.length ? depositedFull.reduce((t, d) => t + d.total, 0) / depositedFull.length : null;

  return (
    <main className="container">
      <Nav current="/portfolio" />
      <h1 className="page-title">Portafoglio</h1>
      <p className="page-lead">ETF, azioni, crypto e buoni postali: quanto valgono, quanto rendono, dove sono. I buoni si aggiungono in <Link href="/buoni">Buoni postali</Link>.</p>

      {error && <div className="notice error">{error}</div>}
      {warning && <div className="notice">{warning}</div>}
      {loadError && <div className="notice error">{loadError}</div>}

      {rows.length > 0 && (
        <HeroCard
          label="Valore oggi"
          value={<CountUp value={s.value} />}
          stamp={`${rows.length} ${rows.length === 1 ? "posizione" : "posizioni"}${multi ? ` · ${used.length} broker` : ""}`}
          chips={
            <>
              {s.gain !== null && s.cost ? (
                <span className="chip">
                  <span className={`delta ${s.gain >= 0 ? "better" : "worse"}`}>
                    {s.gain >= 0 ? "▲" : "▼"} {signed(s.gain)} ({pctSigned(s.gain / s.cost)})
                  </span>
                </span>
              ) : null}
              {s.cost !== null && (
                <span className="chip">
                  Investiti <span className="hero-alt-value">{eur(s.cost)}</span>
                  {s.partial ? " (con prezzo di carico)" : ""}
                </span>
              )}
              {bonds.length > 0 && holdings.length > 0 && (
                <span className="chip">
                  Senza buoni postali <span className="hero-alt-value">{eur(all.value)}</span>
                </span>
              )}
              {avgDeposit !== null && avgDeposit > 0 && <span className="chip">versi <span className="hero-alt-value">{eur0(avgDeposit)}</span> al mese</span>}
            </>
          }
        />
      )}

      {multi && (
        <nav className="periods" aria-label="Broker">
          <Link className="period" href="/portfolio" aria-current={!only ? "page" : undefined}>Tutti</Link>
          {used.map((b) => (
            <Link key={b} className="period" href={`/portfolio?vedi=${encodeURIComponent(b)}`} aria-current={only === b ? "page" : undefined}>{b}</Link>
          ))}
        </nav>
      )}

      {rows.length > 0 && (
        <p className="chart-note">
          Tocca una posizione per i dettagli o per cambiarla. La barra è il guadagno o la perdita su quanto hai versato.
        </p>
      )}
      {groups.map(({ broker, items }) => {
        const t = totals(items);
        return (
          <section key={broker} className={`card bank pos-group${side}`}>
            <div className="bank-head">
              <div>
                <div className="bank-name">{broker}</div>
                {items.length > 0 && <div className="bank-meta">{items.length} {items.length === 1 ? "posizione" : "posizioni"}</div>}
              </div>
              <div className="row-end">
                <div className="bank-sum">{eur(t.value)}</div>
                <GainPill gain={t.gain} cost={t.cost} />
              </div>
            </div>
            {items.length === 0 && <p className="bank-meta">Nessuna posizione. Aggiungi la prima qui sotto.</p>}
            {[...items].sort((a, b) => (b.value ?? 0) - (a.value ?? 0)).map((h) => {
              const also = shared.get(h.id);
              return (
                <RowFold
                  key={h.id}
                  head={
                    <>
                      <span className="tx-avatar sq" style={{ "--av": colorOf(h.cls) } as CSSProperties} aria-hidden>{tickerOf(h)}</span>
                      <span className="row-main">
                        <span className="row-title">{h.name}</span>
                        <span className="row-sub">
                          {num(h.qty)} quote{h.price !== null && <> · {eur(h.price)}</>}
                        </span>
                        <PerfBar gain={h.gain} cost={h.cost} max={perfMax} />
                      </span>
                      <span className="row-end">
                        {h.value !== null ? <span className="amount">{eur(h.value)}</span> : <span className="err">{h.error ?? "Prezzo non disponibile"}</span>}
                        <GainPill gain={h.gain} cost={h.cost} />
                      </span>
                    </>
                  }
                >
                  <div>
                    {h.id}
                    {h.symbol && h.symbol !== h.id ? ` · ${h.symbol}` : ""} · {ASSET_CLASSES[h.cls]}
                  </div>
                  {h.price !== null && (
                    <div>
                      Prezzo <strong>{eur(h.price)}</strong>
                      {h.priceSource === "manuale" ? " (inserito a mano)" : ""}
                    </div>
                  )}
                  {h.avgCost ? (
                    <div>
                      Carico medio <strong>{eur(h.avgCost)}</strong>
                      {h.cost !== null && <>, investiti <strong>{eur(h.cost)}</strong></>}
                      {h.gain !== null && <>, {h.gain >= 0 ? "guadagno" : "perdita"} <strong>{signed(h.gain)}</strong></>}
                    </div>
                  ) : (
                    <div>Senza prezzo di carico: aggiungilo da Modifica per vedere guadagno e perdita.</div>
                  )}
                  {also && (
                    <div className="shared-note">
                      Anche su {[...new Set(also.brokers)].filter((b) => b !== h.broker).join(" e ")}: in tutto {num(also.qty)} quote, {eur(also.value)}
                    </div>
                  )}
                  <div className="row-actions">
                    <Link className="btn btn-ghost" href={`/portfolio?edit=${encodeURIComponent(editKey(h))}${only ? `&vedi=${encodeURIComponent(only)}` : ""}#modulo`}>Modifica</Link>
                    <form method="post" action="/api/portfolio">
                      <input type="hidden" name="action" value="delete" />
                      <input type="hidden" name="broker" value={h.broker} />
                      <input type="hidden" name="id" value={h.id} />
                      <button className="btn btn-ghost danger" type="submit">Elimina</button>
                    </form>
                  </div>
                </RowFold>
              );
            })}
          </section>
        );
      })}

      {bonds.length > 0 && !only && (
        <section className={`card bank pos-group${side}`}>
          <div className="bank-head">
            <div>
              <div className="bank-name">Buoni postali</div>
              <div className="bank-meta">{bonds.length} {bonds.length === 1 ? "buono" : "buoni"}, Poste</div>
            </div>
            <div className="row-end">
              <div className="bank-sum">{eur(bondTotals.value)}</div>
              <GainPill gain={bondTotals.gain} cost={bondTotals.cost} />
            </div>
          </div>
          {bondRows.map((r) => (
            <RowFold
              key={r.key}
              head={
                <>
                  <span className="tx-avatar sq" style={{ "--av": `var(--c${typeColor(r.type)})` } as CSSProperties} aria-hidden>BFP</span>
                  <span className="row-main">
                    <span className="row-title">{r.name}</span>
                    <span className="row-sub">{r.where}</span>
                    <PerfBar gain={r.value !== null && r.cost ? r.value - r.cost : null} cost={r.cost} max={perfMax} />
                  </span>
                  <span className="row-end">
                    {r.value !== null ? <span className="amount">{eur(r.value)}</span> : <span className="err">Valore non disponibile</span>}
                    <GainPill gain={r.value !== null && r.cost ? r.value - r.cost : null} cost={r.cost} />
                  </span>
                </>
              }
            >
              <div>
                {r.cost !== null && <>Versati <strong>{eur(r.cost)}</strong></>}
                {r.value !== null && r.cost ? <>, {r.value >= r.cost ? "guadagno" : "perdita"} <strong>{signed(r.value - r.cost)}</strong></> : null}
                {yearly(r) !== null && <>, rende {pct1(yearly(r)!)} l’anno</>}
              </div>
              <div className="row-actions">
                <Link className="btn btn-ghost" href="/buoni">Apri Buoni postali</Link>
              </div>
            </RowFold>
          ))}
        </section>
      )}

      {s.byType.length === 1 && (
        <section className="card chart-card">
          <StackBar caption={multi ? "Dove sono investiti, sommando i broker" : "Dove sono investiti"} rows={rows.map((r) => ({ key: r.key, label: r.name, value: r.value ?? 0 }))} />
        </section>
      )}
      {(s.byType.length > 1 || byBroker.length > 1) && (
        <section className="card chart-card" aria-labelledby="where-title">
          <div className="chart-title" id="where-title">Dove sono</div>
          {holdings.length > 0 && <p className="chart-note">Il tipo è dedotto dal nome; se è sbagliato, cambialo da Modifica sulla posizione.</p>}
          <div className="where-grid">
            <div>
              <div className="where-head">Per tipo</div>
              <div className="alloc-bar" role="img" aria-label={s.byType.map((t) => `${t.type} ${pct1(t.value / s.value)}`).join(", ")}>
                {s.byType.map((t) => (
                  <span key={t.type} className={`alloc-seg c${t.color}`} style={{ flexGrow: t.value / s.value }} title={`${t.type}: ${eur(t.value)}`} />
                ))}
              </div>
              <div className="alloc-legend">
                {s.byType.map((t) => (
                  <div key={t.type} className="alloc-item">
                    <span className={`swatch c${t.color}`} aria-hidden />
                    <span className="alloc-label">{t.type}</span>
                    <span className="alloc-pct">{pct1(t.value / s.value)}</span>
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
                      <span className="alloc-pct">{pct1(g.value / s.value)}</span>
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

      <AddFold title={editing ? `Modifica ${editing.name}` : "Aggiungi o aggiorna posizione"} open={!!editing || holdings.length === 0}>
        <form key={editing ? editKey(editing) : "new"} className="form-grid" method="post" action="/api/portfolio">
          <p className="form-hint">
            Per aggiornare dopo un acquisto del PAC, reinserisci lo stesso ISIN e broker con le quote totali nuove.
            Le posizioni Scalable si aggiornano anche da sole, con la sincronizzazione automatica.
          </p>
          {/* In modifica broker e ISIN restano quelli della posizione: sono la sua chiave, cambiarli ne creerebbe una seconda */}
          {editing && <input type="hidden" name="broker" value={editing.broker} />}
          <label>
            Broker
            <select name={editing ? undefined : "broker"} defaultValue={lastBroker} disabled={!!editing}>
              {BROKERS.map((b) => (
                <option key={b} value={b}>{b}</option>
              ))}
            </select>
          </label>
          <label>
            ISIN o simbolo
            <input name="id" required placeholder="es. IE00B44Z5B48, per Bitcoin BTC-EUR" autoCapitalize="characters" defaultValue={editing?.id} readOnly={!!editing} />
          </label>
          {editing && <p className="form-hint">Per spostarla su un altro broker, eliminala e aggiungila di nuovo.</p>}
          <label>
            Quote totali possedute
            <input name="qty" required inputMode="decimal" placeholder="es. 12,3456" defaultValue={it(editing?.qty)} />
          </label>
          <label>
            Prezzo medio di carico in € (facoltativo, per vedere guadagno e perdita)
            <input name="avgCost" inputMode="decimal" placeholder="es. 98,40" defaultValue={it(editing?.avgCost)} />
          </label>
          <label>
            Tipo
            <select name="assetClass" defaultValue={editing?.assetClass ?? ""}>
              <option value="">Automatico (dal nome)</option>
              {Object.entries(ASSET_CLASSES).map(([k, label]) => (
                <option key={k} value={k}>{label}</option>
              ))}
            </select>
          </label>
          <label>
            Nome (facoltativo)
            <input name="name" placeholder="es. MSCI ACWI" defaultValue={editing?.name} />
          </label>
          <label>
            Prezzo manuale in € (facoltativo, usato se il prezzo live non è disponibile)
            <input name="manualPrice" inputMode="decimal" placeholder="es. 245,10" defaultValue={it(editing?.manualPrice)} />
          </label>
          <button className="btn btn-primary" type="submit">Salva</button>
          {editing && <Link className="btn btn-ghost" href={only ? `/portfolio?vedi=${encodeURIComponent(only)}` : "/portfolio"}>Annulla</Link>}
        </form>
      </AddFold>
      <ImportForm brokers={BROKERS} defaultBroker={lastBroker} />
    </main>
  );
}
