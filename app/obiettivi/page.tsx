import Link from "next/link";
import { AddFold } from "@/app/add-fold";
import { headers } from "next/headers";
import { Nav } from "@/app/nav";
import { Ring } from "@/app/screen-ui";
import { CountUp } from "@/app/count-up";
import { psuHeadersFrom } from "@/lib/data";
import { hasStore, listSessions } from "@/lib/store";
import { loadOverview, type Overview } from "@/lib/overview";
import { loadMovements } from "@/lib/transactions";
import { analysisMoves } from "@/lib/analysis-store";
import { averageMonth, monthlyFlows, type Movement } from "@/lib/flows";
import { periodOf } from "@/lib/period";
import { todayRome } from "@/lib/history";
import { goalAccounts, goalCurrent, listGoals, type Goal } from "@/lib/goal-store";
import { goalProgress, type GoalLink } from "@/lib/goals";
import { overviewPeriod } from "@/lib/pay-period";

export const dynamic = "force-dynamic";

const eur0 = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: "always" }).format(n);
const pct = (n: number) => new Intl.NumberFormat("it-IT", { style: "percent", maximumFractionDigits: 0 }).format(n);
const it = (n: number | null) => (n !== null ? String(n).replace(".", ",") : undefined);
const monthLabel = (ym: string) => new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("it-IT", { month: "long", year: "numeric", timeZone: "UTC" });
const linkValue = (l: GoalLink) => (l.kind === "account" ? `account:${l.id}` : l.kind);

function linkLabel(g: Goal, accounts: { id: string; label: string }[]) {
  const l = g.link;
  if (l.kind === "manual") return "messo da parte a mano";
  if (l.kind === "cash") return "tutta la liquidità";
  if (l.kind === "net") return "patrimonio netto";
  return accounts.find((a) => a.id === l.id)?.label ?? "conto non più collegato";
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
  const per = o ? overviewPeriod(o) : undefined;
  const avg = o ? averageMonth(monthlyFlows(moves, per), periodOf(today, per), true) : null;
  const accounts = o ? goalAccounts(o) : [];
  const editing = editId ? goals.find((g) => g.id === editId) ?? null : null;
  // In testa: quanto hai messo da parte in tutto, su quanto ti serve, e quanti sono in ritardo
  const progress = o ? goals.map((g) => ({ g, current: goalCurrent(g, o!) })) : [];
  const sumCurrent = progress.reduce((t, x) => t + Math.min(x.current ?? 0, x.g.target), 0);
  const sumTarget = goals.reduce((t, g) => t + g.target, 0);
  const late = progress.filter((x) => x.current !== null && goalProgress(x.g, x.current, avg?.saved ?? null, today).onTrack === false).length;

  return (
    <main className="container">
      <Nav current="/obiettivi" />
      <h1 className="page-title">Obiettivi</h1>
      <p className="page-lead">
        Un traguardo e, se vuoi, una scadenza: fondo emergenza, anticipo casa, viaggio. Saldi ti dice quando ci arrivi al ritmo di oggi.
      </p>

      {error && <div className="notice error">{error}</div>}
      {loadError && <div className="notice error">{loadError}</div>}

      {o && goals.length > 0 && (
        <section className="hero" aria-labelledby="goal-label">
          <span id="goal-label" className="hero-label">Messo da parte per i tuoi obiettivi</span>
          <div className="hero-value"><CountUp value={sumCurrent} /></div>
          <div className="hero-chips">
            <span className="chip">di {eur0(sumTarget)}</span>
            <span className="chip">{goals.length} {goals.length === 1 ? "obiettivo" : "obiettivi"}</span>
            {late > 0 && <span className="chip chip-warn">{late} in ritardo</span>}
            {avg && avg.saved > 0 && <span className="chip">risparmi {eur0(avg.saved)} al mese</span>}
          </div>
        </section>
      )}

      <div className="goal-list">
      {o && goals.map((g) => {
        const current = goalCurrent(g, o);
        if (current === null) {
          return (
            <section key={g.id} className="card goal-card">
              <Ring value={0} max={1} label={`${g.name}: conto non letto`} size={88}><span className="ring-value">?</span></Ring>
              <div className="goal-body">
                <div className="goal-name">{g.name}</div>
                <p className="goal-plan">Il conto collegato non è stato letto o non c’è più: <Link href={`/obiettivi?edit=${g.id}#modulo`}>cambia il collegamento</Link>.</p>
              </div>
            </section>
          );
        }
        const p = goalProgress(g, current, avg?.saved ?? null, today);
        return (
          <section key={g.id} className={`card goal-card${p.reached ? " is-done" : ""}`}>
            <Ring value={Math.min(current, g.target)} max={g.target} label={`${g.name}: ${pct(p.share)}`} size={88} tone={p.reached ? "pos" : p.onTrack === false ? "neg" : "accent"}>
              <span className="ring-value">{pct(p.share)}</span>
            </Ring>
            <div className="goal-body">
              <div className="goal-name">
                {g.name}
                {p.reached ? <span className="badge badge-ok">raggiunto</span> : p.onTrack === false ? <span className="badge">in ritardo</span> : p.onTrack === true ? <span className="badge badge-ok">in tempo</span> : null}
              </div>
              <div className="goal-figs">
                <strong>{eur0(current)}</strong> di {eur0(g.target)}
                {!p.reached && <span className="goal-left"> · mancano {eur0(p.remaining)}</span>}
              </div>
              <div className="goal-meta">
                {linkLabel(g, accounts)}
                {g.deadline && ` · entro ${monthLabel(g.deadline)}`}
                {g.note && ` · ${g.note}`}
              </div>
              {!p.reached && (
                <p className="goal-plan">
                  {p.pace && p.eta ? (
                    <>
                      Con {eur0(p.pace)} al mese{p.paceSource === "average" ? " (il tuo risparmio medio)" : ""} ci arrivi {/^[aeiou]/.test(monthLabel(p.eta)) ? "ad" : "a"} <strong>{monthLabel(p.eta)}</strong>
                      {p.onTrack === true ? ", in tempo." : p.onTrack === false ? ", dopo la scadenza." : "."}
                    </>
                  ) : (
                    <>Scrivi quanto ci metti ogni mese per sapere quando ci arrivi.</>
                  )}
                  {p.needed !== null && p.onTrack !== true && (
                    <> Per la scadenza servono {eur0(p.needed)} al mese{p.monthsLeft === 0 ? " (la scadenza è questo mese o è passata)" : ""}.</>
                  )}
                </p>
              )}
              <div className="goal-actions">
                {g.link.kind === "manual" && (
                  <details className="quick">
                    <summary>Aggiorna</summary>
                    <form method="post" action="/api/goals">
                      <input type="hidden" name="action" value="saved" />
                      <input type="hidden" name="id" value={g.id} />
                      <input name="saved" inputMode="decimal" aria-label="Messo da parte" defaultValue={it(g.saved)} />
                      <button className="btn" type="submit">Salva</button>
                    </form>
                  </details>
                )}
                <Link className="link-btn" href={`/obiettivi?edit=${g.id}#modulo`}>Modifica</Link>
                <form method="post" action="/api/goals">
                  <input type="hidden" name="action" value="delete" />
                  <input type="hidden" name="id" value={g.id} />
                  <button className="link-btn danger" type="submit">Elimina</button>
                </form>
              </div>
            </div>
          </section>
        );
      })}
      </div>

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
              {accounts.map((a) => <option key={a.id} value={`account:${a.id}`}>Conto: {a.label}</option>)}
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
