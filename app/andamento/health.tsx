import type { CSSProperties } from "react";
import Link from "next/link";
import type { Overview } from "@/lib/overview";
import { todayRome } from "@/lib/history";
import { computeAndStoreHealth, getWeights, healthHistory } from "@/lib/health-store";
import { HEALTH_LABELS, type HealthKey, type HealthMonth, type HealthScore, type Weights } from "@/lib/health";
import { periodName } from "@/lib/period";
import { IconBubble, type IconName } from "@/app/icons";
import { Ring } from "@/app/screen-ui";

const num1 = (x: number) => x.toFixed(1).replace(".", ",");
const monthLabel = (m: string) => `${periodName(m)} ${m.slice(0, 4)}`;
const tone = (score: number): "pos" | "neg" | "accent" => (score >= 7 ? "pos" : score < 4 ? "neg" : "accent");
const ICON: Record<HealthKey, IconName> = { autonomia: "shield", risparmio: "wallet", rata: "receipt", tasso: "flame", patrimonio: "bank", pensione: "umbrella" };
const delta = (x: number) => `${x > 0 ? "+" : x < 0 ? "−" : "±"}${num1(Math.abs(x))}`;

/** In cima ad Andamento. Il voto della salute finanziaria, da 1 a 10: componenti, mese per mese, cosa ti porta al punto dopo, pesi. */
export async function Health({ o, ok, formError }: { o: Overview; ok: boolean; formError: string | null }) {
  let health: HealthScore | null = null;
  let history: HealthMonth[] = [];
  let weights: Weights | null = null;
  let error: string | null = null;
  try {
    [{ health }, weights] = await Promise.all([computeAndStoreHealth(o, todayRome()), getWeights()]);
    history = await healthHistory();
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }
  const last = history.slice(-12);
  const prev = history.length > 1 ? history.at(-2)! : null;

  const weakest = health ? [...health.parts].filter((p) => p.weight).sort((a, b) => a.score - b.score)[0] ?? null : null;

  return (
    <section id="salute" className="anchor" aria-label="Salute finanziaria">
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
          <section className="hero balance-card" aria-label="Voto della salute finanziaria">
            <div className="health-hero">
              <Ring value={health.score} max={10} label={`Voto ${num1(health.score)} su 10`} size={140} tone={health.score < 4 ? "neg" : "accent"}>
                <span className="ring-value">{num1(health.score)}</span>
                <span className="ring-sub">su 10</span>
              </Ring>
              <div className="health-facts">
                <span className="hero-label">Salute finanziaria</span>
                <span className="chip">
                  {prev ? (
                    <span className={`delta ${health.score >= prev.score ? "better" : "worse"}`}>
                      {health.score >= prev.score ? "▲" : "▼"} {delta(health.score - prev.score)} rispetto a {monthLabel(prev.month)}
                    </span>
                  ) : (
                    "primo mese registrato"
                  )}
                </span>
                {weakest && (
                  <span className="chip">
                    Punto debole <span className="hero-alt-value">{weakest.label}</span>
                  </span>
                )}
                <span className="chip">
                  {health.nextScore ? <>Prossimo punto <span className="hero-alt-value">{health.nextScore}</span></> : "Sei al massimo"}
                </span>
              </div>
            </div>
          </section>

          <h3 className="form-title">Le componenti</h3>
          <div className="comp-grid">
            {health.parts.map((p) => (
              <div key={p.key} className={`card comp${p.weight ? "" : " off"}`}>
                <Ring value={p.score} max={10} label={`${p.label}: ${num1(p.score)} su 10`} size={56} tone={tone(p.score)}>
                  <span className="ring-value">{num1(p.score)}</span>
                </Ring>
                <div className="row-main">
                  <div className="comp-name">{p.label}</div>
                  <div className="comp-text">{p.display}</div>
                  <div className="comp-text">
                    obiettivo {p.target} · {p.weight ? `peso ${p.weight}` : "non conta (dato mancante)"}
                  </div>
                </div>
              </div>
            ))}
          </div>

          {health.next.length > 0 && (
            <section className="card chart-card">
              <div className="chart-title">Cosa ti porta a {health.nextScore}</div>
              <p className="chart-note">Basta una di queste, da sola (a parità del resto):</p>
              <ul className="steps">
                {health.next.map((n) => (
                  <li key={n.key}>
                    <IconBubble name={ICON[n.key]} tone="s1" />
                    <span>
                      <strong>{HEALTH_LABELS[n.key]}:</strong> {n.text}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {last.length > 0 && (
            <section className="card chart-card">
              <div className="chart-title">Il voto mese per mese</div>
              <div className="vbars">
                {last.map((h, i) => {
                  const before = i > 0 ? last[i - 1] : null;
                  return (
                    <div
                      key={h.month}
                      className={`vbar${i === last.length - 1 ? " last" : ""}`}
                      style={{ "--i": i } as CSSProperties}
                      role="img"
                      aria-label={`${monthLabel(h.month)}: ${num1(h.score)}${before ? `, ${delta(h.score - before.score)}` : ""}`}
                    >
                      <span className="vbar-track">
                        <span className="vbar-fill" style={{ height: `${Math.max(3, h.score * 10)}%` }}>
                          <span className="vbar-score">{num1(h.score)}</span>
                        </span>
                      </span>
                      <span className="vbar-month">{periodName(h.month).slice(0, 3)}</span>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {weights && (
            <details className="card fold-card" open={ok || !!formError}>
              <summary>
                <span className="form-title">Quanto conta ogni componente</span>
                <span className="row-chev" aria-hidden />
              </summary>
              <form className="form-grid" method="post" action="/api/health">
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
            </details>
          )}
          <p className="fineprint">
            Il voto pesa sei componenti e si aggiorna ogni giorno; per ogni mese dei conti resta l’ultimo. È un indicatore per orientarti, non una valutazione del merito creditizio. Spese e risparmio sono al netto delle spese divise e senza le spese una tantum.
          </p>
        </>
      )}
    </section>
  );
}
