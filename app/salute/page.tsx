import Link from "next/link";
import { headers } from "next/headers";
import { Nav } from "@/app/nav";
import { psuHeadersFrom } from "@/lib/data";
import { hasStore } from "@/lib/store";
import { loadOverview } from "@/lib/overview";
import { todayRome } from "@/lib/history";
import { computeAndStoreHealth, getWeights, healthHistory } from "@/lib/health-store";
import { HEALTH_LABELS, type HealthKey, type HealthMonth, type HealthScore, type Weights } from "@/lib/health";
import { periodName } from "@/lib/period";

export const dynamic = "force-dynamic";

const num1 = (x: number) => x.toFixed(1).replace(".", ",");
const monthLabel = (m: string) => `${periodName(m)} ${m.slice(0, 4)}`;
const delta = (x: number) => `${x > 0 ? "+" : x < 0 ? "−" : "±"}${num1(Math.abs(x))}`;

/** Il voto della salute finanziaria, da 1 a 10: componenti, andamento mese per mese, cosa ti porta al punto dopo, pesi. */
export default async function HealthPage(props: PageProps<"/salute">) {
  const sp = await props.searchParams;
  const ok = sp.ok === "1";
  const formError = typeof sp.error === "string" ? sp.error : null;
  let health: HealthScore | null = null;
  let history: HealthMonth[] = [];
  let weights: Weights | null = null;
  let error: string | null = null;
  if (hasStore()) {
    try {
      const o = await loadOverview(psuHeadersFrom(await headers()));
      const today = todayRome();
      [{ health }, weights] = await Promise.all([computeAndStoreHealth(o, today), getWeights()]);
      history = await healthHistory();
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
  }
  const last = history.slice(-12);
  const prev = history.length > 1 ? history.at(-2)! : null;

  return (
    <main className="container">
      <Nav current="/salute" />
      <h1 className="page-title">Salute finanziaria</h1>
      <p className="page-lead">
        Un voto da 1 a 10 fatto di sei componenti pesate: autonomia, risparmio, peso delle rate, tasso dei debiti, patrimonio netto e fondo pensione. Si
        aggiorna ogni giorno; per ogni mese dei conti resta l’ultimo voto.
      </p>
      {error && <div className="notice error">{error}</div>}
      {formError && <div className="notice error">{formError}</div>}
      {ok && <div className="notice ok">Pesi salvati.</div>}
      {!health && !error && (
        <div className="card empty">
          <p>Collega una banca per calcolare il voto.</p>
          <Link className="btn btn-primary" href="/connect">Collega una banca</Link>
        </div>
      )}
      {health && (
        <>
          <div className="tiles">
            <div className="tile">
              <span className="tile-label">Voto</span>
              <span className="tile-value">{num1(health.score)} / 10</span>
              <span className="tile-sub">{prev ? `${delta(health.score - prev.score)} rispetto a ${monthLabel(prev.month)}` : "primo mese registrato"}</span>
            </div>
            <div className="tile">
              <span className="tile-label">Punto debole</span>
              <span className="tile-value tile-value-text">{[...health.parts].filter((p) => p.weight).sort((a, b) => a.score - b.score)[0]?.label ?? "—"}</span>
              <span className="tile-sub">la componente con il voto più basso</span>
            </div>
            <div className="tile">
              <span className="tile-label">Prossimo punto</span>
              <span className="tile-value">{health.nextScore ?? "—"}</span>
              <span className="tile-sub">{health.nextScore ? "vedi sotto cosa ti ci porta" : "sei al massimo"}</span>
            </div>
          </div>

          <section className="card chart-card">
            <div className="chart-title">Le componenti</div>
            {health.parts.map((p) => (
              <div key={p.key} className="account">
                <div style={{ flex: 1 }}>
                  <div className="account-label">
                    {p.label}
                    {p.weight ? <span className="hbar-sub"> · peso {p.weight}</span> : <span className="hbar-sub"> · non conta (dato mancante)</span>}
                  </div>
                  <div className="account-iban">
                    {p.display} · obiettivo {p.target}
                  </div>
                  <div className="meter">
                    <div className="meter-track">
                      <span className={`meter-fill${p.score < 4 ? " high" : ""}`} style={{ width: `${Math.max(2, p.score * 10)}%` }} />
                    </div>
                  </div>
                </div>
                <div className="amount">{num1(p.score)}</div>
              </div>
            ))}
          </section>

          {health.next.length > 0 && (
            <section className="card chart-card">
              <div className="chart-title">Cosa ti porta a {health.nextScore}</div>
              <p className="chart-note">Basta una di queste, da sola (a parità del resto):</p>
              <ul className="claude-list">
                {health.next.map((n) => (
                  <li key={n.key}>
                    <strong>{HEALTH_LABELS[n.key]}:</strong> {n.text}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {last.length > 0 && (
            <section className="card chart-card">
              <div className="chart-title">Andamento</div>
              {last.map((h, i) => {
                const before = i > 0 ? last[i - 1] : null;
                return (
                  <div key={h.month} className="account">
                    <div style={{ flex: 1 }}>
                      <div className="account-label">{monthLabel(h.month)}</div>
                      <div className="meter">
                        <div className="meter-track">
                          <span className="meter-fill" style={{ width: `${h.score * 10}%` }} />
                        </div>
                      </div>
                    </div>
                    <div className="amount">
                      {num1(h.score)}
                      {before && <span className="hbar-sub"> {delta(h.score - before.score)}</span>}
                    </div>
                  </div>
                );
              })}
            </section>
          )}

          {weights && (
            <form className="card form-grid" method="post" action="/api/health">
              <div className="form-title">Quanto conta ogni componente</div>
              <p className="form-hint">Pesi relativi da 0 a 100 (0 la toglie dal voto). Contano le proporzioni, non la somma.</p>
              {(Object.keys(weights) as HealthKey[]).map((k) => (
                <label key={k}>
                  {HEALTH_LABELS[k]}
                  <input name={k} type="number" inputMode="numeric" min={0} max={100} defaultValue={weights[k]} />
                </label>
              ))}
              <button className="btn btn-primary" type="submit">Salva</button>
              <button className="btn" type="submit" name="reset" value="1">Torna ai predefiniti</button>
            </form>
          )}
          <p className="fineprint">
            Un indicatore per orientarti, non una valutazione del merito creditizio. Spese e risparmio sono al netto delle spese divise e senza le spese una tantum.
          </p>
        </>
      )}
    </main>
  );
}
