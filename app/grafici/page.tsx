import Link from "next/link";
import { headers } from "next/headers";
import { after } from "next/server";
import { Nav } from "@/app/nav";
import { AllocationBar, HoldingBars, Meter, SplitChart } from "@/app/charts";
import { TrendChart } from "@/app/trend-chart";
import { psuHeadersFrom } from "@/lib/data";
import { hasStore } from "@/lib/store";
import { byAssetClass, byInstrument } from "@/lib/portfolio";
import { loadOverview, type Overview } from "@/lib/overview";
import { CATEGORIES } from "@/lib/beni";
import { recordSnapshot, todayRome } from "@/lib/history";
import { monthsUntil, untilLabel } from "@/lib/pension-calc";
import { publicPensionNet } from "@/lib/pension-tax";
import { Gain, longDate, qty, share, years } from "@/app/detail-format";

export const dynamic = "force-dynamic";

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

/** Tutto in grafici: composizione, debiti, andamento nel tempo e ogni sezione dell'app. */
export default async function ChartsPage() {
  if (!hasStore()) {
    return (
      <main className="container">
        <Nav current="/grafici" />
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
        <Nav current="/grafici" />
        <div className="notice error">{e instanceof Error ? e.message : String(e)}</div>
      </main>
    );
  }
  const t = o.totals;
  const assets = Math.max(0, t.cash) + t.holdings + t.bonds + t.beni + t.pension;
  const liabilities = t.cards + t.debts;

  const accounts = [
    ...o.banks.flatMap((b) =>
      b.accounts
        .filter((a) => a.currency === "EUR" && a.amount !== null && a.amount > 0)
        .map((a) => ({ key: a.uid, label: `${b.bank}, ${a.label}`, value: a.amount ?? 0 })),
    ),
    ...o.manual.filter((a) => a.currency === "EUR" && a.amount > 0).map((a) => ({ key: a.id, label: a.name, value: a.amount })),
  ];
  const owed = [
    ...o.debts.map((d) => ({ key: `d-${d.id}`, label: d.name, value: d.amount })),
    ...o.cards.map((c) => ({ key: `c-${c.id}`, label: `Carta ${c.name}`, value: c.balance })),
  ];
  const beniByCat = CATEGORIES.map((c) => ({ key: c, label: c, value: o.beni.filter((p) => p.category === c).reduce((s, p) => s + p.value, 0) }));
  const instruments = byInstrument(o.holdings);
  const classes = byAssetClass(o.holdings);
  const multiBroker = new Set(o.holdings.map((h) => h.broker)).size > 1;
  const noCost = instruments.filter((i) => i.gain === null).length;
  const bondsKnown = o.bonds.filter((b) => b.valueSource !== "nominale");
  const bondsCapital = bondsKnown.reduce((s, b) => s + b.capital, 0);
  const bondsGain = bondsKnown.reduce((s, b) => s + b.value - b.capital, 0);
  const beniWithPrice = o.beni.filter((p) => p.purchasePrice);
  const beniPaid = beniWithPrice.reduce((s, p) => s + (p.purchasePrice ?? 0), 0);
  const beniNowOfPaid = beniWithPrice.reduce((s, p) => s + p.value, 0);
  const snap = o.today;
  if (snap) after(() => recordSnapshot(snap));
  const days = o.days;
  const series = (f: (s: (typeof days)[number]) => number) => days.map((s) => ({ date: s.date, value: f(s) }));

  return (
    <main className="container">
      <Nav current="/grafici" />
      <h1 className="page-title">Grafici</h1>
      <p className="page-lead">Tutto quello che hai e tutto quello che devi, in un colpo d’occhio.</p>

      {o.failed > 0 && <div className="notice">{o.failed} conti non letti: esclusi dai grafici.</div>}

      <div className="tiles">
        <Tile label="Patrimonio netto" value={t.net} neg={t.net < 0} sub="come in Panoramica" />
        <Tile label="Con i beni" value={t.netWithBeni} neg={t.netWithBeni < 0} sub={`+ ${eur(t.beni)} di beni`} />
        <Tile label="Cosa possiedi" value={assets} sub={t.pension > 0 ? "liquidità, investimenti, beni, pensione" : "liquidità, investimenti, beni"} />
        <Tile label="Cosa devi" value={-liabilities} neg={liabilities > 0} sub="debiti e carte" />
      </div>

      <section className="card chart-card">
        <div className="chart-title">Cosa possiedi</div>
        <p className="chart-note">Ogni voce ha lo stesso colore in tutta l’app.</p>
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

      <h2 className="section-head">Nel tempo</h2>
      <Trend title="Patrimonio netto" note="Una fotografia al giorno" points={series((s) => s.total)} slot={1} />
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

      <h2 className="section-head">Saldi</h2>
      {accounts.length > 0 ? (
        <section className="card chart-card">
          <HoldingBars caption={`Liquidità per conto: ${eur(t.cash)}`} rows={accounts} slot={1} />
        </section>
      ) : (
        <p className="chart-note">Nessun conto con saldo positivo.</p>
      )}

      <h2 className="section-head">Investimenti</h2>
      {(o.holdings.length > 0 || o.bonds.length > 0) && (
        <p className="chart-note">
          Investito in tutto <strong>{eur(t.invested)}</strong>
          {assets > 0 && <>, il {share(t.invested / assets)} di quello che possiedi</>}: {eur(t.holdings)} tra ETF, oro e crypto
          {t.bonds > 0 && <> e {eur(t.bonds)} in buoni postali</>}.
        </p>
      )}
      {o.holdings.length > 0 && (
        <div className="duo">
          <section className="card chart-card">
            <HoldingBars
              caption={`Posizioni: ${eur(t.holdings)}`}
              note="Ogni strumento con il suo valore di oggi e la quota sul portafoglio."
              rows={instruments.map((i) => ({
                key: i.id,
                label: i.name,
                value: i.value,
                sub: (
                  <>
                    {qty(i.qty)} quote
                    {i.gain !== null && i.cost ? <> · <Gain gain={i.gain} cost={i.cost} /></> : <> · senza prezzo di carico</>}
                    {i.brokers.length > 1 || multiBroker ? <> · {[...new Set(i.brokers)].join(", ")}</> : null}
                  </>
                ),
              }))}
              slot={2}
            />
            {t.holdingsGain !== null && t.holdingsCost ? (
              <p className="chart-note" style={{ margin: "12px 0 0" }}>
                Hai pagato <strong>{eur(t.holdingsCost)}</strong> le posizioni con prezzo di carico, che oggi valgono {eur(t.holdingsCost + t.holdingsGain)}:{" "}
                <Gain gain={t.holdingsGain} cost={t.holdingsCost} />.
                {noCost > 0 && (
                  <> {noCost === 1 ? "Una posizione non ha" : `${noCost} posizioni non hanno`} il prezzo di carico: aggiungilo in <Link href="/portfolio">Portafoglio</Link> per vederne il guadagno.</>
                )}
              </p>
            ) : (
              <p className="chart-note" style={{ margin: "12px 0 0" }}>
                Per vedere guadagni e perdite aggiungi il prezzo di carico in <Link href="/portfolio">Portafoglio</Link>.
              </p>
            )}
          </section>
          <section className="card chart-card">
            <HoldingBars
              caption="Per tipo"
              note="Quanto pesa ogni tipo di investimento: più è diviso, meno dipendi da uno solo."
              rows={classes.map((c) => {
                const n = o.holdings.filter((h) => h.cls === c.cls && (h.value ?? 0) > 0).length;
                return { key: c.cls, label: c.label, value: c.value, sub: n === 1 ? "1 posizione" : `${n} posizioni` };
              })}
              slot={2}
            />
          </section>
        </div>
      )}
      {o.bonds.length > 0 && (
        <section className="card chart-card">
          <HoldingBars
            caption={`Buoni postali: ${eur(t.bonds)}`}
            note={
              bondsCapital > 0 && bondsGain !== 0 ? (
                <>Sottoscritti {eur(bondsCapital)}, maturati finora <Gain gain={bondsGain} cost={bondsCapital} /> al netto delle tasse.</>
              ) : (
                "Valori di rimborso netti, cioè quanto incasseresti chiudendoli oggi."
              )
            }
            rows={o.bonds.map((b) => ({
              key: b.id,
              label: b.name,
              value: b.value,
              sub: (
                <>
                  {eur(b.capital)} dal {longDate(b.subscribedAt)}
                  {b.valueSource !== "nominale" && <> · <Gain gain={b.value - b.capital} cost={b.capital} /> in {years(b.yearsHeld)}</>}
                  {b.matured ? " · scaduto, non matura più" : b.maturityYears !== null ? ` · dura fino a ${b.maturityYears} anni` : ""}
                  {b.valueSource === "stima" ? " · stima" : b.valueSource === "nominale" ? " · solo nominale" : ""}
                </>
              ),
            }))}
            slot={3}
          />
        </section>
      )}
      {o.holdings.length === 0 && o.bonds.length === 0 && <p className="chart-note">Nessun investimento.</p>}

      <h2 className="section-head">Beni</h2>
      {o.beni.length > 0 ? (
        <>
          <p className="chart-note">
            Valgono <strong>{eur(t.beni)}</strong> se li vendessi oggi. Non entrano nel patrimonio netto della Panoramica: con i beni
            arriveresti a {eur(t.netWithBeni)}.
            {beniPaid > 0 && <> Li hai pagati {eur(beniPaid)}: <Gain gain={beniNowOfPaid - beniPaid} cost={beniPaid} /> da allora.</>}
          </p>
          <div className="duo">
            <section className="card chart-card">
              <HoldingBars
                caption={`Per categoria: ${eur(t.beni)}`}
                rows={beniByCat.map((c) => {
                  const n = o.beni.filter((p) => p.category === c.key).length;
                  return { ...c, sub: n === 1 ? "1 bene" : `${n} beni` };
                })}
                slot={4}
              />
            </section>
            <section className="card chart-card">
              <HoldingBars
                caption="I più preziosi"
                rows={o.beni
                  .slice()
                  .sort((a, b) => b.value - a.value)
                  .slice(0, 6)
                  .map((p) => ({
                    key: p.id,
                    label: p.name,
                    value: p.value,
                    sub: (
                      <>
                        {p.category}
                        {p.purchasePrice ? (
                          <>
                            {" "}· pagato {eur(p.purchasePrice)}
                            {p.purchaseDate && <> nel {p.purchaseDate.slice(0, 4)}</>} · <Gain gain={p.value - p.purchasePrice} cost={p.purchasePrice} />
                          </>
                        ) : null}
                      </>
                    ),
                  }))}
                slot={4}
              />
            </section>
          </div>
        </>
      ) : (
        <p className="chart-note">Nessun bene. <Link href="/beni">Aggiungine uno</Link>.</p>
      )}

      <h2 className="section-head">Pensione</h2>
      {o.pensionFunds.length > 0 || o.publicPension ? (
        <>
          <p className="chart-note">
            {o.pensionFunds.length > 0 && (
              <>
                Nel fondo pensione hai <strong>{eur(t.pension)}</strong>, bloccati fino alla pensione: non entrano nel patrimonio netto.
                {t.pensionGain !== null && t.pensionContributed ? <> {o.pensionFunds.some((f) => f.paid === null) ? "Nei fondi di cui sai il versato hai messo" : "Hai versato"} {eur(t.pensionContributed)}: <Gain gain={t.pensionGain} cost={t.pensionContributed} />.</> : null}{" "}
              </>
            )}
            {o.publicPension && (
              <>
                La pensione pubblica stimata è di {eur(o.publicPension.monthly)} {o.publicPension.gross === false ? "netti" : `lordi (circa ${eur(publicPensionNet(o.publicPension))} netti)`} al mese,{" "}
                {untilLabel(monthsUntil(o.publicPension.from, todayRome()))}.
              </>
            )}
          </p>
          {o.pensionFunds.length > 1 && (
            <section className="card chart-card">
              <HoldingBars caption={`Fondi pensione: ${eur(t.pension)}`} rows={o.pensionFunds.map((f) => ({ key: f.id, label: f.name, value: f.current }))} slot={5} />
            </section>
          )}
        </>
      ) : (
        <p className="chart-note">Nessun fondo pensione. <Link href="/pensione">Aggiungilo</Link>.</p>
      )}

      <h2 className="section-head">Carte di credito</h2>
      {o.cards.length > 0 ? (
        <section className="card bank">
          {o.cards.map((c) => (
            <div key={c.id} className="account" style={{ display: "block" }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
                <div className="account-label">{c.name}</div>
                <div className={`amount${c.balance > 0 ? " neg" : ""}`}>{eur(-c.balance)}</div>
              </div>
              {c.limit ? (
                <Meter used={c.balance} limit={c.limit} label={c.name} />
              ) : (
                <div className="account-iban">Nessun plafond impostato</div>
              )}
            </div>
          ))}
        </section>
      ) : (
        <p className="chart-note">Nessuna carta.</p>
      )}
    </main>
  );
}
