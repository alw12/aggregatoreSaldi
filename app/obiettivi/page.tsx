import Link from "next/link";
import { AddFold } from "@/app/add-fold";
import { headers } from "next/headers";
import { Nav } from "@/app/nav";
import { psuHeadersFrom } from "@/lib/data";
import { hasStore, listSessions } from "@/lib/store";
import { loadOverview, type Overview } from "@/lib/overview";
import { loadMovements } from "@/lib/transactions";
import { analysisMoves } from "@/lib/analysis-store";
import { averageMonth, monthlyFlows, type Movement } from "@/lib/flows";
import { periodCfg, periodOf } from "@/lib/period";
import { todayRome } from "@/lib/history";
import { goalAccounts, goalCurrent, listGoals, type Goal } from "@/lib/goal-store";
import { goalProgress, type GoalLink } from "@/lib/goals";

export const dynamic = "force-dynamic";

const eur = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" }).format(n);
const eur0 = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: "always" }).format(n);
const pct = (n: number) => new Intl.NumberFormat("it-IT", { style: "percent", maximumFractionDigits: 0 }).format(n);
const it = (n: number | null) => (n !== null ? String(n).replace(".", ",") : undefined);
const monthLabel = (ym: string) => new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("it-IT", { month: "long", year: "numeric", timeZone: "UTC" });
const linkValue = (l: GoalLink) => (l.kind === "account" ? `account:${l.id}` : l.kind);

function linkLabel(g: Goal, accounts: { id: string; name: string }[]) {
  const l = g.link;
  if (l.kind === "manual") return "messo da parte a mano";
  if (l.kind === "cash") return "tutta la liquidità";
  if (l.kind === "net") return "patrimonio netto";
  return accounts.find((a) => a.id === l.id)?.name ?? "conto non più collegato";
}

/** Obiettivi di risparmio: traguardo, scadenza e quanto manca, al tuo ritmo. */
export default async function GoalsPage({ searchParams }: PageProps<"/obiettivi">) {
  const sp = await searchParams;
  const error = typeof sp.error === "string" ? sp.error : null;
  const editId = typeof sp.edit === "string" ? sp.edit : null;
  const today = todayRome();

  let goals: Goal[] = [];
  let o: Overview | null = null;
  let moves: Movement[] = [];
  let loadError: string | null = null;
  if (hasStore()) {
    try {
      const psu = psuHeadersFrom(await headers());
      [moves, o, goals] = await Promise.all([
        listSessions().then((s) => (s.length ? loadMovements(psu).then((r) => analysisMoves(r.moves)) : [])),
        loadOverview(psu),
        listGoals(),
      ]);
    } catch (e) {
      loadError = e instanceof Error ? e.message : String(e);
    }
  }
  const per = o ? periodCfg(o.budget) : undefined;
  const avg = o ? averageMonth(monthlyFlows(moves, per), periodOf(today, per)) : null;
  const accounts = o ? goalAccounts(o) : [];
  const editing = editId ? goals.find((g) => g.id === editId) ?? null : null;

  return (
    <main className="container">
      <Nav current="/obiettivi" />
      <h1 className="page-title">Obiettivi</h1>
      <p className="page-lead">
        Un traguardo e una scadenza: fondo emergenza, anticipo casa, viaggio. Collegalo a un conto, alla liquidità o al patrimonio netto, oppure
        aggiorna tu quanto hai messo da parte.
        {avg && avg.saved > 0 && <> Negli ultimi mesi hai risparmiato in media {eur0(avg.saved)} al mese.</>}
      </p>

      {error && <div className="notice error">{error}</div>}
      {loadError && <div className="notice error">{loadError}</div>}

      {o && goals.map((g) => {
        const current = goalCurrent(g, o);
        if (current === null) {
          return (
            <section key={g.id} className="card bank">
              <div className="bank-head"><div className="bank-name">{g.name}</div><div className="bank-sum">{eur(g.target)}</div></div>
              <p className="chart-note">Il conto collegato non è stato letto o non c’è più: <Link href={`/obiettivi?edit=${g.id}#modulo`}>cambia il collegamento</Link>.</p>
            </section>
          );
        }
        const p = goalProgress(g, current, avg?.saved ?? null, today);
        return (
          <section key={g.id} className="card bank">
            <div className="bank-head">
              <div>
                <div className="bank-name">
                  {g.name}
                  {p.reached ? <span className="badge">raggiunto</span> : p.onTrack === false ? <span className="badge">in ritardo</span> : null}
                </div>
                <div className="bank-meta">
                  {linkLabel(g, accounts)}
                  {g.deadline && ` · entro ${monthLabel(g.deadline)}`}
                  {g.note && ` · ${g.note}`}
                </div>
              </div>
              <div className="bank-sum">
                {eur(current)}
                <div className="gain gain-pct">di {eur(g.target)}</div>
              </div>
            </div>
            <div className="meter" role="meter" aria-valuemin={0} aria-valuemax={g.target} aria-valuenow={current} aria-label={`${g.name}: ${pct(p.share)}`}>
              <div className="meter-track"><span className="meter-fill" style={{ width: `${p.share * 100}%` }} /></div>
              <div className="meter-text">
                {pct(p.share)}
                {!p.reached && <> · mancano {eur(p.remaining)}</>}
              </div>
            </div>
            {!p.reached && (
              <p className="chart-note" style={{ margin: "8px 0 0" }}>
                {p.needed !== null && (
                  <>Per arrivarci entro {monthLabel(g.deadline!)} servono {eur(p.needed)} al mese{p.monthsLeft === 0 ? " (la scadenza è questo mese o è passata)" : ""}. </>
                )}
                {p.pace && p.eta ? (
                  <>
                    Con {eur(p.pace)} al mese{p.paceSource === "average" ? " (il tuo risparmio medio, che vale per tutti gli obiettivi insieme)" : ""} ci arrivi {/^[aeiou]/.test(monthLabel(p.eta)) ? "ad" : "a"}{" "}
                    {monthLabel(p.eta)}
                    {p.onTrack === true ? ", in tempo." : p.onTrack === false ? ", dopo la scadenza." : "."}
                  </>
                ) : (
                  <>Indica quanto ci metti ogni mese per sapere quando ci arrivi.</>
                )}
              </p>
            )}
            <div className="row-actions" style={{ marginTop: 8 }}>
              {g.link.kind === "manual" && (
                <details className="quick">
                  <summary>Aggiorna messo da parte</summary>
                  <form method="post" action="/api/goals">
                    <input type="hidden" name="action" value="saved" />
                    <input type="hidden" name="id" value={g.id} />
                    <input name="saved" inputMode="decimal" aria-label="Messo da parte" defaultValue={it(g.saved)} />
                    <button className="btn" type="submit">Salva</button>
                  </form>
                </details>
              )}
              <Link className="btn btn-ghost" href={`/obiettivi?edit=${g.id}#modulo`}>Modifica</Link>
              <form method="post" action="/api/goals">
                <input type="hidden" name="action" value="delete" />
                <input type="hidden" name="id" value={g.id} />
                <button className="btn btn-ghost danger" type="submit">Elimina</button>
              </form>
            </div>
          </section>
        );
      })}

      {!goals.length && !loadError && <div className="card empty"><p>Nessun obiettivo. Aggiungi il primo qui sotto, per esempio un fondo emergenza di 3-6 mesi di spese.</p></div>}

      <AddFold title={editing ? `Modifica ${editing.name}` : "Aggiungi un obiettivo"} open={!!editing || goals.length === 0}>
        <form key={editing?.id ?? "new"} className="form-grid" method="post" action="/api/goals">
          {editing && <input type="hidden" name="id" value={editing.id} />}
          <label>
            Nome
            <input name="name" required maxLength={80} placeholder="es. Fondo emergenza" defaultValue={editing?.name} />
          </label>
          <label>
            Traguardo in €
            <input name="target" required inputMode="decimal" placeholder={avg && avg.spending > 0 ? `es. ${Math.round(avg.spending * 6)} (6 mesi di spese)` : "es. 6.000"} defaultValue={it(editing?.target ?? null)} />
          </label>
          <label>
            Entro (facoltativo)
            <input name="deadline" type="month" defaultValue={editing?.deadline ?? undefined} />
          </label>
          <label>
            Quanto hai già
            <select name="link" defaultValue={editing ? linkValue(editing.link) : "manual"}>
              <option value="manual">Lo scrivo io</option>
              <option value="cash">Tutta la liquidità</option>
              <option value="net">Il patrimonio netto</option>
              {accounts.map((a) => <option key={a.id} value={`account:${a.id}`}>Conto: {a.name}</option>)}
            </select>
          </label>
          <label>
            Già messo da parte in € (se lo scrivi tu)
            <input name="saved" inputMode="decimal" placeholder="es. 1.200" defaultValue={it(editing?.saved ?? null)} />
          </label>
          <label>
            Quanto ci metti al mese in € (facoltativo)
            <input name="monthly" inputMode="decimal" placeholder={avg && avg.saved > 0 ? `vuoto = risparmio medio, ${eur0(avg.saved)}` : "es. 300"} defaultValue={it(editing?.monthly ?? null)} />
          </label>
          <label>
            Nota (facoltativo)
            <input name="note" maxLength={200} placeholder="es. sul conto deposito" defaultValue={editing?.note ?? undefined} />
          </label>
          <button className="btn btn-primary" type="submit">Salva</button>
          {editing && <Link className="btn btn-ghost" href="/obiettivi">Annulla</Link>}
        </form>
      </AddFold>
    </main>
  );
}
