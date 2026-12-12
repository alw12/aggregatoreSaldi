import Link from "next/link";
import { Nav } from "@/app/nav";
import { hasStore } from "@/lib/store";
import { todayRome } from "@/lib/history";
import { listSavings } from "@/lib/extras-store";
import { savingsSummary, type SavingsSummary } from "@/lib/savings-log";

export const dynamic = "force-dynamic";

const eur = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" }).format(n);
const monthYear = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("it-IT", { month: "long", year: "numeric", timeZone: "UTC" });

/** Registro dei risparmi ottenuti: le azioni fatte per spendere meno, con il totale che cresce. */
export default async function SavingsLogPage(props: PageProps<"/risparmi">) {
  const sp = await props.searchParams;
  const formError = typeof sp.error === "string" ? sp.error : null;
  const today = todayRome();
  let s: SavingsSummary | null = null;
  let error: string | null = null;
  if (hasStore()) {
    try {
      s = savingsSummary(await listSavings(), today);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
  }

  return (
    <main className="container">
      <Nav current="/risparmi" />
      <h1 className="page-title">Risparmi ottenuti</h1>
      <p className="page-lead">
        Ogni volta che tagli una spesa (un abbonamento più piccolo, un conto senza canone, una disdetta) segnala qui: vedi quanto vale all’anno e quanto
        ti ha già fatto risparmiare. Gli abbonamenti da tagliare li trovi in <Link href="/abbonamenti">Abbonamenti</Link>, i costi dei conti in{" "}
        <Link href="/costo-conti">Costo dei conti</Link>.
      </p>
      {error && <div className="notice error">{error}</div>}
      {formError && <div className="notice error">{formError}</div>}

      {s && s.items.length > 0 && (
        <>
          <div className="tiles">
            <div className="tile">
              <span className="tile-label">All’anno</span>
              <span className="tile-value">{eur(s.yearly)}</span>
              <span className="tile-sub">{eur(s.monthly)} al mese</span>
            </div>
            <div className="tile">
              <span className="tile-label">Già risparmiati</span>
              <span className="tile-value">{eur(s.realized)}</span>
              <span className="tile-sub">da quando valgono</span>
            </div>
            <div className="tile">
              <span className="tile-label">Nel {today.slice(0, 4)}</span>
              <span className="tile-value">{eur(s.thisYear)}</span>
              <span className="tile-sub">da gennaio</span>
            </div>
          </div>
          <section className="card chart-card">
            <div className="chart-title">Le azioni</div>
            {s.items.map((a) => (
              <div key={a.id} className="account">
                <div>
                  <div className="account-label">{a.action}</div>
                  <div className="account-iban">
                    da {monthYear(a.date)} · già {eur(a.realized)}
                    {a.note ? ` · ${a.note}` : ""}
                  </div>
                  <form method="post" action="/api/savings">
                    <input type="hidden" name="action" value="remove" />
                    <input type="hidden" name="id" value={a.id} />
                    <button className="link-btn" type="submit">Elimina</button>
                  </form>
                </div>
                <div className="amount">+{eur(a.yearly)}<span className="muted-sum"> /anno</span></div>
              </div>
            ))}
          </section>
        </>
      )}

      {hasStore() && (
        <form className="card form-grid" method="post" action="/api/savings">
          <input type="hidden" name="action" value="add" />
          <div className="form-title">Hai tagliato una spesa?</div>
          <label>
            Cosa hai cambiato
            <input name="what" required maxLength={120} placeholder="es. Netflix Premium → Standard" />
          </label>
          <label>
            Da quando
            <input name="date" type="date" defaultValue={today} />
          </label>
          <label>
            Quanto risparmi (€)
            <input name="amount" inputMode="decimal" required placeholder="es. 84" />
          </label>
          <label>
            Ogni
            <select name="per" defaultValue="anno">
              <option value="anno">anno</option>
              <option value="mese">mese</option>
            </select>
          </label>
          <label>
            Nota (facoltativa)
            <input name="note" maxLength={200} />
          </label>
          <button className="btn btn-primary" type="submit">Aggiungi</button>
        </form>
      )}
    </main>
  );
}
