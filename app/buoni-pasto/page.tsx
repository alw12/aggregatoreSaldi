import Link from "next/link";
import { Nav } from "@/app/nav";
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
        Un conto a parte: ogni mese, il giorno dello stipendio, arrivano i buoni ({s.perMonth} da {eur(s.value)}); quando li usi li segni qui. Non entrano nella
        liquidità né nel patrimonio. Quelli arrivati davvero mese per mese, dai cedolini, sono in <Link href="/stipendio">Stipendio</Link>.
      </p>
      {error && <div className="notice error">{error}</div>}
      {formError && <div className="notice error">{formError}</div>}

      {w && (
        <>
          <div className="tiles">
            <div className="tile">
              <span className="tile-label">Ne hai</span>
              <span className="tile-value">{w.count}</span>
              <span className="tile-sub">{eur(w.amount)}</span>
            </div>
            <div className="tile">
              <span className="tile-label">Usati da {day(w.lastCredit ?? s.since)}</span>
              <span className="tile-value">{w.usedThisMonth}</span>
              <span className="tile-sub">{w.avgUse !== null ? `in media ${it(w.avgUse)} al mese` : "media dopo il primo mese"}</span>
            </div>
            <div className="tile">
              <span className="tile-label">Prossimi</span>
              <span className="tile-value">+{s.perMonth}</span>
              <span className="tile-sub">
                il {day(w.nextCredit)}
                {w.monthsLeft !== null ? ` · quelli che hai bastano ${it(w.monthsLeft)} mesi` : ""}
              </span>
            </div>
          </div>

          <form className="card form-grid" method="post" action="/api/meal">
            <input type="hidden" name="action" value="use" />
            <div className="form-title">Hai usato dei buoni?</div>
            <label>
              Quanti
              <input name="count" type="number" inputMode="numeric" min={1} max={100} required placeholder="es. 2" />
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
        <form className="card form-grid" method="post" action="/api/meal">
          <input type="hidden" name="action" value="settings" />
          <div className="form-title">{w ? "Correggi il saldo o le impostazioni" : "Apri il conto dei buoni"}</div>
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
      )}
    </main>
  );
}
