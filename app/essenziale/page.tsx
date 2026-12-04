import Link from "next/link";
import { headers } from "next/headers";
import { after } from "next/server";
import { Nav } from "@/app/nav";
import { TrendChart } from "@/app/trend-chart";
import { psuHeadersFrom } from "@/lib/data";
import { hasStore } from "@/lib/store";
import { loadOverview, type Overview } from "@/lib/overview";
import { recordSnapshot, todayRome } from "@/lib/history";
import { computeAlerts } from "@/lib/alerts";
import { forecastMonth, runway } from "@/lib/budget";
import { periodCfg } from "@/lib/period";
import { loadMovements } from "@/lib/transactions";

export const dynamic = "force-dynamic";

const eur = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" }).format(n);
const eur0 = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: "always" }).format(n);
const months1 = (n: number) => new Intl.NumberFormat("it-IT", { maximumFractionDigits: 1 }).format(n);
const shortDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("it-IT", { day: "numeric", month: "short", timeZone: "UTC" });
const monthName = (ym: string) => new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("it-IT", { month: "long", timeZone: "UTC" });

const MAX_ALERTS = 3;

function Tile({ label, value, sub, neg, href }: { label: string; value: string; sub?: string; neg?: boolean; href?: string }) {
  const body = (
    <>
      <span className="tile-label">{label}</span>
      <span className={`tile-value${neg ? " neg" : ""}`}>{value}</span>
      {sub && <span className="tile-sub">{sub}</span>}
    </>
  );
  return href ? <Link href={href} className="tile tile-link">{body}</Link> : <div className="tile">{body}</div>;
}

/** Solo le cose essenziali: quanto hai sui conti, quanto è investito, quanto devi, il mese e cosa sistemare. */
export default async function EssentialPage() {
  if (!hasStore()) {
    return (
      <main className="container">
        <Nav current="/essenziale" />
        <div className="notice">Storage non configurato.</div>
      </main>
    );
  }

  const psu = psuHeadersFrom(await headers());
  let o: Overview;
  try {
    o = await loadOverview(psu);
  } catch (e) {
    return (
      <main className="container">
        <Nav current="/essenziale" />
        <div className="notice error">{e instanceof Error ? e.message : String(e)}</div>
      </main>
    );
  }

  if (o.isEmpty) {
    return (
      <main className="container">
        <Nav current="/essenziale" />
        <div className="card empty">
          <p>Collega una banca o aggiungi a mano un conto per vedere l’essenziale.</p>
          <Link className="btn btn-primary" href="/connect">Collega la prima banca</Link>
        </div>
      </main>
    );
  }

  const snap = o.today;
  if (snap) after(() => recordSnapshot(snap));

  const t = o.totals;
  const today = todayRome();
  // La Panoramica legge i movimenti solo dalla cache: qui, se è vuota, li rilegge per il mese e l'autonomia
  const moves = o.moves.length || !o.banks.length ? o.moves : ((await loadMovements(psu).catch(() => null))?.moves ?? []);
  const per = periodCfg(o.budget);
  const f = moves.length ? forecastMonth(moves, today, per) : null;
  const autonomy = runway(t.cash, t.cards, moves, today, per);
  const alerts = computeAlerts({ ...o, moves }, today);
  const owed = t.cards + t.debts;
  const trend = o.days.map((s) => ({ date: s.date, value: s.cash }));

  return (
    <main className="container">
      <Nav current="/essenziale" />

      <section className="hero" aria-labelledby="ess-label">
        <div id="ess-label" className="hero-label">Sui conti</div>
        <div className="hero-value">{eur(t.cash)}</div>
        <div className="hero-alt">
          <span className="hero-alt-label">Patrimonio netto</span>
          <span className="hero-alt-value">{eur(t.net)}</span>
        </div>
        {o.failed > 0 && <div className="hero-sub">{o.failed} {o.failed === 1 ? "conto non letto, escluso" : "conti non letti, esclusi"} dai totali.</div>}
      </section>

      <div className="tiles">
        <Tile label="Investito" value={eur0(t.invested)} sub="ETF, crypto e buoni" href="/investimenti" />
        <Tile
          label="Da pagare"
          value={eur0(owed > 0 ? -owed : 0)}
          neg={owed > 0}
          sub={owed > 0 ? [t.cards > 0 && `carte ${eur0(t.cards)}`, t.debts > 0 && `debiti ${eur0(t.debts)}`].filter(Boolean).join(", ") : "niente"}
          href={t.debts > 0 ? "/debiti" : "/carte"}
        />
        {autonomy && (
          <Tile
            label="Autonomia"
            value={`${months1(autonomy.months)} ${autonomy.months >= 0.95 && autonomy.months < 1.05 ? "mese" : "mesi"}`}
            sub={`spese medie ${eur0(autonomy.monthly)} al mese`}
            href="/budget"
          />
        )}
        {f && f.basis > 0 && (
          <Tile
            label={`Fine ${monthName(f.month)}`}
            value={eur0(f.saved)}
            neg={f.saved < 0}
            sub={f.saved >= 0 ? "risparmio previsto" : "spenderai più di quanto entra"}
            href="/budget"
          />
        )}
      </div>

      {alerts.length > 0 && (
        <>
          <h2 className="section-head">Da sistemare</h2>
          <ul className="alerts essential-alerts">
            {alerts.slice(0, MAX_ALERTS).map((a) => (
              <li key={a.key} className={`alert ${a.level}`}>
                <Link href={a.href}>{a.text}</Link>
              </li>
            ))}
          </ul>
          {alerts.length > MAX_ALERTS && (
            <p className="chart-note">
              Altri {alerts.length - MAX_ALERTS} in <Link href="/avvisi">Avvisi</Link>.
            </p>
          )}
        </>
      )}

      {trend.length >= 2 && (
        <section className="card chart-card">
          <div className="chart-title">Sui conti nel tempo</div>
          <p className="chart-note">Dal {shortDate(trend[0].date)}.</p>
          <TrendChart points={trend} label="Sui conti" />
        </section>
      )}

      <p className="chart-note">
        Tutti i dettagli in <Link href="/">Panoramica</Link>.
      </p>
    </main>
  );
}
