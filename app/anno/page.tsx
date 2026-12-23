import Link from "next/link";
import { Icon, type IconName } from "@/app/icons";
import { headers } from "next/headers";
import { Nav } from "@/app/nav";
import { FlowChart, HoldingBars } from "@/app/charts";
import { CountUp } from "@/app/count-up";
import { FactsTrack, YearLead, type LeadPart } from "./year-story";
import { Delta } from "@/app/delta";
import { psuHeadersFrom } from "@/lib/data";
import { hasStore, listSessions } from "@/lib/store";
import { loadMovements, withOlder, type MovementsResult } from "@/lib/transactions";
import { analysisMoves } from "@/lib/analysis-store";
import { listDebts } from "@/lib/debts";
import { loadCatOpts } from "@/lib/cat-store";
import { loadHistory, todayRome, type Snapshot } from "@/lib/history";
import type { CatOpts } from "@/lib/categories";
import { CATEGORIES } from "@/lib/categories";
import { defaultYear, monthLong, reviewYears, yearReview } from "@/lib/year-review";

export const dynamic = "force-dynamic";

const eur0 = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: "always" }).format(n);
const pct = (n: number) => new Intl.NumberFormat("it-IT", { style: "percent", maximumFractionDigits: 0 }).format(n);
const dayLong = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("it-IT", { day: "numeric", month: "long", timeZone: "UTC" });
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** La frase d'apertura dell'anno, a pezzi: gli importi in grassetto. */
function lead(year: string, partial: boolean, t: { income: number; spending: number; saved: number; rate: number | null }): LeadPart[] {
  const parts: LeadPart[] = [
    { text: `Nel ${year}${partial ? ", finora," : ""} sono entrati ` },
    { text: eur0(t.income), strong: true },
    { text: " e ne sono usciti " },
    { text: eur0(t.spending), strong: true },
  ];
  if (t.saved > 0) {
    parts.push({ text: ": hai messo da parte " }, { text: eur0(t.saved), strong: true });
    parts.push({ text: t.rate !== null ? `, il ${pct(t.rate)} di quello che hai guadagnato.` : "." });
  } else if (Math.round(t.saved) === 0) {
    // Niente messo da parte: conta di quanto è salito o sceso il conto
    const left = t.income - t.spending;
    parts.push({ text: left >= 0 ? ": sul conto sono rimasti " : ": hai speso " }, { text: eur0(Math.abs(left)), strong: true }, { text: left >= 0 ? "." : " più di quanto è entrato." });
  } else {
    parts.push({ text: ": hai speso " }, { text: eur0(Math.abs(t.saved)), strong: true }, { text: " più di quanto è entrato." });
  }
  return parts;
}

/** Una scheda del riepilogo: un numero e una frase. */
/** `money`: il valore è un importo (si sfoca con "nascondi importi"). */
function Fact({ icon, label, value, sub, href, money }: { icon: IconName; label: string; value: string; sub?: React.ReactNode; href?: string; money?: boolean }) {
  const body = (
    <>
      <span className="yr-icon" aria-hidden><Icon name={icon} size={18} /></span>
      <span className="yr-label">{label}</span>
      <span className={`yr-value${money ? " yr-money" : ""}`}>{value}</span>
      {sub && <span className="yr-sub">{sub}</span>}
    </>
  );
  return href ? <Link className="card yr-fact yr-link" href={href}>{body}</Link> : <div className="card yr-fact">{body}</div>;
}

/**
 * Il tuo anno: entrate, uscite e risparmio, patrimonio, mesi, categorie, posti, la spesa più grande e gli
 * abbonamenti, a schede. Il 31 dicembre arriva anche su Telegram.
 */
export default async function YearPage({ searchParams }: PageProps<"/anno">) {
  const sp = await searchParams;
  let data: MovementsResult | null = null;
  let cat: CatOpts = {};
  let history: Snapshot[] = [];
  let hasBanks = false;
  let error: string | null = null;
  if (hasStore()) {
    try {
      const psu = psuHeadersFrom(await headers());
      [hasBanks, data, cat, history] = await Promise.all([
        listSessions().then((s) => s.length > 0),
        listSessions().then((s) => (s.length ? loadMovements(psu).then(async (r) => ({ ...r, moves: await analysisMoves(await withOlder(r.moves)) })) : null)),
        listDebts().catch(() => []).then(loadCatOpts),
        loadHistory(800).catch(() => []),
      ]);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
  }
  const moves = data?.moves ?? [];
  const today = todayRome();
  const years = reviewYears(moves);
  const year = typeof sp.anno === "string" && years.includes(sp.anno) ? sp.anno : defaultYear(years, today);
  const r = year ? yearReview(moves, year, today, cat, history) : null;
  const t = r?.totals;
  const topCat = r?.categories.find((c) => c.key !== "altro") ?? null;

  // Le schede, nell'ordine in cui si raccontano (solo quelle che hanno qualcosa da dire)
  const facts: React.ReactNode[] = [];
  if (r) {
    if (r.bestMonth && r.bestMonth.saved > 0)
      facts.push(<Fact key="best" icon="trophy" label="Il mese migliore" value={cap(monthLong(r.bestMonth.month))} sub={<>{eur0(r.bestMonth.saved)} messi da parte</>} href={`/report?mese=${r.bestMonth.month}`} />);
    if (r.priciestMonth)
      facts.push(<Fact key="pricy" icon="card" label="Il mese più caro" value={cap(monthLong(r.priciestMonth.month))} sub={<>{eur0(r.priciestMonth.spending)} di uscite</>} href={`/report?mese=${r.priciestMonth.month}`} />);
    if (topCat)
      facts.push(<Fact key="cat" icon="tag" label="La categoria più cara" value={topCat.label} sub={<>{eur0(topCat.total)}, il {pct(topCat.share)} delle spese</>} href={`/movimenti?cat=${topCat.key}`} />);
    if (r.frequent)
      facts.push(<Fact key="freq" icon="pin" label="Dove sei andato più spesso" value={r.frequent.party} sub={<>{r.frequent.count} volte, {eur0(r.frequent.total)} in tutto</>} href={`/movimenti?q=${encodeURIComponent(r.frequent.party)}`} />);
    if (r.biggest)
      facts.push(<Fact key="big" money icon="receipt" label="La spesa più grande" value={eur0(r.biggest.amount)} sub={<>{r.biggest.party}, il {dayLong(r.biggest.date)} · {CATEGORIES[r.biggest.category].label}</>} />);
    if (r.subscriptions > 0)
      facts.push(<Fact key="subs" money icon="repeat" label="Abbonamenti" value={eur0(r.subscriptions)} sub="pagati nell’anno" href="/abbonamenti" />);
    facts.push(<Fact key="count" icon="cart" label="Spese" value={String(r.purchases)} sub={<>{eur0(r.perDay)} al giorno in media</>} />);
    if (r.weekday && r.weekday.share > 0.17)
      facts.push(<Fact key="day" icon="calendar" label="Il giorno in cui spendi di più" value={cap(r.weekday.name)} sub={<>il {pct(r.weekday.share)} delle spese</>} />);
  }

  return (
    <main className="container">
      <Nav current="/anno" />
      <h1 className="page-title">Il tuo anno</h1>
      <p className="page-lead">L’anno in numeri: quanto è entrato e uscito, quanto hai messo da parte, i mesi, le categorie e i posti. Il 31 dicembre arriva anche su Telegram.</p>

      {error && <div className="notice error">{error}</div>}
      {!hasBanks && !error && (
        <div className="card empty">
          <p>Il riepilogo dell’anno si fa con i movimenti delle banche collegate.</p>
          <Link className="btn btn-primary" href="/connect">Collega una banca</Link>
        </div>
      )}
      {hasBanks && !r && !error && (
        <div className="card empty">
          <p>Nessun movimento letto finora.</p>
        </div>
      )}

      {years.length > 1 && (
        <nav className="periods" aria-label="Anno">
          {years.map((y) => (
            <Link key={y} className="period" href={`/anno?anno=${y}`} aria-current={y === year ? "page" : undefined}>
              {y}
              {y === today.slice(0, 4) && " · in corso"}
            </Link>
          ))}
        </nav>
      )}

      {r && t && (
        <>
          <section className="hero yr-hero" aria-labelledby="yr-label">
            <span id="yr-label" className="hero-label">
              Risparmiati nel {r.year}
              {r.partial && " finora"}
            </span>
            <div className="hero-value">
              <CountUp value={t.saved} good="none" />
            </div>
            <div className="hero-chips">
              {t.rate !== null && t.saved > 0 && <span className="chip">il {pct(t.rate)} delle entrate</span>}
              {r.prev && (
                <span className="chip">
                  <Delta now={t.saved} before={r.prev.saved} good="up" suffix={`sul ${Number(r.year) - 1}`} />
                </span>
              )}
              <span className="chip">conto corrente {t.balance >= 0 ? "+" : "−"}{eur0(Math.abs(t.balance))}</span>
            </div>
            {!r.fullYear && (
              <p className="hero-sub">
                Dal {dayLong(r.from)}: prima di allora Saldi non aveva i movimenti{r.partial ? "" : ", quindi l’anno è incompleto"}.
              </p>
            )}
          </section>

          <div className="tiles">
            <div className="tile">
              <span className="tile-label">Entrate</span>
              <span className="tile-value">{eur0(t.income)}</span>
              <span className="tile-sub"><Delta now={t.income} before={r.prev?.income ?? null} good="up" /></span>
            </div>
            <div className="tile">
              <span className="tile-label">Uscite</span>
              <span className="tile-value">{eur0(t.spending)}</span>
              <span className="tile-sub">{r.prev ? <Delta now={t.spending} before={r.prev.spending} good="down" /> : `${eur0(r.perDay)} al giorno`}</span>
            </div>
            {r.net && (
              <div className="tile">
                <span className="tile-label">Patrimonio</span>
                <span className={`tile-value${r.net.delta < 0 ? " neg" : ""}`}>
                  {r.net.delta >= 0 ? "+" : "−"}
                  {eur0(Math.abs(r.net.delta))}
                </span>
                <span className="tile-sub">da {eur0(r.net.start)} a {eur0(r.net.end)}</span>
              </div>
            )}
          </div>
          {r.prev && <p className="chart-note">Le frecce sono rispetto allo stesso tratto del {Number(r.year) - 1}.</p>}

          <YearLead parts={lead(r.year, !!r.partial, t)} />

          <FactsTrack count={facts.length}>
            <div className="yr-facts">{facts}</div>
          </FactsTrack>

          {r.months.length > 1 && (
            <section className="card chart-card">
              <div className="chart-title">Mese per mese</div>
              <FlowChart rows={r.months.slice().reverse().map((m) => ({ key: m.month, label: cap(monthLong(m.month)), income: m.income, spending: m.spending, invested: m.invested }))} />
            </section>
          )}

          <div className="duo">
            {r.categories.length > 0 && (
              <section className="card chart-card">
                <HoldingBars caption="Per categoria" rows={r.categories.map((c) => ({ key: c.key, label: c.label, value: c.total }))} slot={2} />
              </section>
            )}
            {r.top.length > 0 && (
              <section className="card chart-card">
                <HoldingBars caption="Dove sono andati più soldi" rows={r.top.map((p) => ({ key: p.party, label: `${p.party}${p.count > 1 ? ` (${p.count})` : ""}`, value: p.total }))} slot={3} />
              </section>
            )}
          </div>
          <p className="chart-note">
            I giroconti tra i tuoi conti non contano; i soldi verso broker, buoni e salvadanai, e i bonifici a te stesso con causale “accantonamento” o “risparmio”, sono messi da parte, non spese. Per un viaggio o un progetto usa le{" "}
            <Link href="/etichette">Etichette</Link>.
          </p>
        </>
      )}
    </main>
  );
}
