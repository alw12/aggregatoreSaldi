import Link from "next/link";
import { Nav } from "@/app/nav";
import { AddFold } from "@/app/add-fold";
import { Icon } from "@/app/icons";
import { hasStore } from "@/lib/store";
import { todayRome } from "@/lib/history";
import { getMealSettings, listMealUses } from "@/lib/extras-store";
import { MEAL_DEFAULT, mealWallet, type MealUse, type MealWalletSettings } from "@/lib/meal-wallet";
import { periodName } from "@/lib/period";

export const dynamic = "force-dynamic";

const eur = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" }).format(n);
const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("it-IT", { day: "numeric", month: "short", timeZone: "UTC" });
const it = (n: number) => String(n).replace(".", ",");

/** Buoni pasto come conto a mano: arrivano ogni mese, si segnano quelli usati. */
export default async function MealVouchersPage(props: PageProps<"/buoni-pasto">) {
  const sp = await props.searchParams;
  const formError = typeof sp.error === "string" ? sp.error : null;
  const today = todayRome();
  let settings: MealWalletSettings | null = null;
  let uses: MealUse[] = [];
  let error: string | null = null;
  if (hasStore()) {
    try {
      [settings, uses] = await Promise.all([getMealSettings(), listMealUses()]);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
  }
  const w = settings ? mealWallet(settings, uses, today) : null;
  const s = settings ?? { ...MEAL_DEFAULT, since: today };

  return (
    <main className="container">
      <Nav current="/buoni-pasto" />
      <h1 className="page-title">Buoni pasto</h1>
      <p className="page-lead">
        Un conto a parte per i buoni: arrivano da soli ogni mese, tu segni quelli che usi. Non entrano nella liquidità né nel patrimonio.
      </p>
      {error && <div className="notice error">{error}</div>}
      {formError && <div className="notice error">{formError}</div>}

      {w && (
        <>
          <section className="hero meal-hero" aria-labelledby="meal-label">
            <span id="meal-label" className="hero-label">Buoni che hai</span>
            <div className="hero-value meal-count">
              {w.count}
              <span className="meal-worth"> · {eur(w.amount)}</span>
            </div>
            <div className="hero-chips">
              <span className="chip">+{s.perMonth} il {day(w.nextCredit)}</span>
              <span className="chip">{w.usedThisMonth} {w.usedThisMonth === 1 ? "usato" : "usati"} dal {day(w.lastCredit ?? s.since)}</span>
              {w.avgUse !== null && <span className="chip">in media {it(w.avgUse)} al mese</span>}
              {w.monthsLeft !== null && <span className="chip">bastano {it(w.monthsLeft)} mesi</span>}
            </div>
          </section>

          {/* Il gesto di tutti i giorni: un tocco */}
          <section className="card meal-use" aria-labelledby="use-title">
            <div className="form-title" id="use-title">Hai usato dei buoni oggi?</div>
            <div className="meal-quick">
              {[1, 2, 4].map((n) => (
                <form key={n} method="post" action="/api/meal">
                  <input type="hidden" name="action" value="use" />
                  <input type="hidden" name="count" value={n} />
                  <button className="btn meal-btn" type="submit" disabled={w.count < n}>
                    <Icon name="ticket" size={18} /> {n === 1 ? "Uno" : n}
                  </button>
                </form>
              ))}
            </div>
            <details className="cat-more">
              <summary>Un altro numero, un altro giorno</summary>
              <form className="form-grid" method="post" action="/api/meal">
                <input type="hidden" name="action" value="use" />
                <label>
                  Quanti
                  <input name="count" type="number" inputMode="numeric" min={1} max={100} required placeholder="es. 3" />
                </label>
                <label>
                  Quando
                  <input name="date" type="date" defaultValue={today} max={today} />
                </label>
                <label>
                  Dove (facoltativo)
                  <input name="note" maxLength={100} placeholder="es. supermercato" />
                </label>
                <button className="btn btn-primary" type="submit">Segna</button>
              </form>
            </details>
          </section>

          {w.months.length > 0 && (
            <section className="card chart-card">
              <div className="chart-title">Mese per mese</div>
              {w.months.map((m) => (
                <div key={m.month} className="account">
                  <div>
                    <div className="account-label">{periodName(m.month)} {m.month.slice(0, 4)}</div>
                    <div className="account-iban">{m.credited ? `arrivati ${m.credited}` : "saldo iniziale"}</div>
                  </div>
                  <div className="amount">{m.used} usati</div>
                </div>
              ))}
            </section>
          )}

          {uses.length > 0 && (
            <section className="card chart-card">
              <div className="chart-title">Ultimi usati</div>
              {uses.slice(0, 20).map((u) => (
                <div key={u.id} className="account">
                  <div>
                    <div className="account-label">
                      {u.count} {u.count === 1 ? "buono" : "buoni"}
                      {u.note ? ` · ${u.note}` : ""}
                    </div>
                    <div className="account-iban">{day(u.date)}{u.date < s.since ? " · prima dell’ultimo saldo, non conta" : ""}</div>
                  </div>
                  <form method="post" action="/api/meal">
                    <input type="hidden" name="action" value="unuse" />
                    <input type="hidden" name="id" value={u.id} />
                    <button className="link-btn" type="submit">Togli</button>
                  </form>
                </div>
              ))}
            </section>
          )}
        </>
      )}

      {hasStore() && (
        w ? (
          <AddFold title="Correggi il saldo o le impostazioni" open={false}>
            <form className="form-grid" method="post" action="/api/meal">
          <input type="hidden" name="action" value="settings" />
          <p className="form-hint">Il numero che scrivi vale da oggi: gli accrediti e i buoni usati prima sono già compresi.</p>
          <label>
            Quanti buoni hai adesso
            <input name="count" type="number" inputMode="numeric" min={0} max={1000} required defaultValue={w ? w.count : undefined} placeholder="es. 12" />
          </label>
          <label>
            Ne arrivano al mese
            <input name="perMonth" type="number" inputMode="numeric" min={0} max={31} defaultValue={s.perMonth} />
          </label>
          <label>
            Valore di un buono (€)
            <input name="value" inputMode="decimal" defaultValue={it(s.value)} />
          </label>
          <label>
            Arrivano il giorno
            <input name="day" type="number" inputMode="numeric" min={1} max={28} defaultValue={s.day} />
          </label>
          <button className="btn btn-primary" type="submit">Salva</button>
            </form>
          </AddFold>
        ) : (
          <>
            <section className="card meal-start">
              <div className="form-title">Come funziona</div>
              <ol className="how-steps">
                <li><span className="how-n" aria-hidden>1</span><span className="how-main"><strong>Scrivi quanti ne hai adesso</strong><span>e quanti ne arrivano ogni mese, con il loro valore.</span></span></li>
                <li><span className="how-n" aria-hidden>2</span><span className="how-main"><strong>Arrivano da soli</strong><span>ogni mese, il giorno che scegli (di solito quello dello stipendio).</span></span></li>
                <li><span className="how-n" aria-hidden>3</span><span className="how-main"><strong>Segni quelli che usi</strong><span>con un tocco. Saldi ti dice quanti te ne restano e per quanto bastano.</span></span></li>
              </ol>
              <p className="chart-note" style={{ margin: "16px 0 0" }}>
                Se carichi i cedolini, quelli arrivati davvero mese per mese sono in <Link href="/stipendio">Stipendio</Link>.
              </p>
            </section>
            <form className="card form-grid" method="post" action="/api/meal">
              <div className="form-title">Apri il conto dei buoni</div>
          <input type="hidden" name="action" value="settings" />
          <p className="form-hint">Il numero che scrivi vale da oggi: gli accrediti e i buoni usati prima sono già compresi.</p>
          <label>
            Quanti buoni hai adesso
            <input name="count" type="number" inputMode="numeric" min={0} max={1000} required defaultValue={undefined} placeholder="es. 12" />
          </label>
          <label>
            Ne arrivano al mese
            <input name="perMonth" type="number" inputMode="numeric" min={0} max={31} defaultValue={s.perMonth} />
          </label>
          <label>
            Valore di un buono (€)
            <input name="value" inputMode="decimal" defaultValue={it(s.value)} />
          </label>
          <label>
            Arrivano il giorno
            <input name="day" type="number" inputMode="numeric" min={1} max={28} defaultValue={s.day} />
          </label>
          <button className="btn btn-primary" type="submit">Salva</button>
            </form>
          </>
        )
      )}
    </main>
  );
}
