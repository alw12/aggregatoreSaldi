import Link from "next/link";
import { Nav } from "@/app/nav";
import { AddFold } from "@/app/add-fold";
import { hasStore } from "@/lib/store";
import { loadMovements } from "@/lib/transactions";
import { loadCreditStatuses } from "@/lib/credit-store";
import { owedByPerson, type CreditStatus } from "@/lib/credits";
import { displayParty } from "@/lib/party";
import { todayRome } from "@/lib/history";

export const dynamic = "force-dynamic";

const eur = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" }).format(n);
const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("it-IT", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const ago = (d: number) => (d === 0 ? "oggi" : d === 1 ? "ieri" : `${d} giorni fa`);

function Row({ s }: { s: CreditStatus }) {
  const c = s.credit;
  return (
    <div className="credit">
      <span className="rec-main">
        <span className="tx-party">{c.person}</span>
        <span className="rec-meta">
          {c.party ? `${displayParty(c.party)}, ` : ""}
          {day(c.date)}
          {!s.settled && ` · ${ago(s.days)}`}
          {c.note && ` · ${c.note}`}
          {s.received > 0 && !s.settled && ` · già tornati ${eur(s.received)}`}
          {s.settled && (c.closed?.how === "manual" ? " · segnato come restituito" : s.repaid.length ? ` · restituiti il ${day(s.repaid.at(-1)!.date)}` : "")}
        </span>
      </span>
      <span className={`due-amt${s.settled ? " credit-done" : ""}`}>{eur(s.settled ? c.amount : s.remaining)}</span>
      <form className="credit-actions" method="post" action="/api/credits">
        <input type="hidden" name="id" value={c.id} />
        {!s.settled && (
          <button className="btn btn-ghost" type="submit" name="action" value="close" title="Li hai ricevuti in un altro modo (contanti, app…)">
            Restituiti
          </button>
        )}
        {s.settled && c.closed?.how === "manual" && (
          <button className="btn btn-ghost" type="submit" name="action" value="reopen">
            Riapri
          </button>
        )}
        <button className="btn btn-ghost" type="submit" name="action" value="delete" aria-label={`Elimina ${c.person}`} title="Elimina">
          ×
        </button>
      </form>
    </div>
  );
}

/**
 * Soldi anticipati per qualcuno: chi te li deve, da quanto, e quelli già restituiti. Il bonifico con il
 * nome della persona chiude il credito da solo (e arriva un messaggio su Telegram).
 */
export default async function CreditsPage({ searchParams }: PageProps<"/crediti">) {
  const sp = await searchParams;
  const str = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const today = todayRome();
  let statuses: CreditStatus[] = [];
  let error: string | null = str("error") || null;
  if (hasStore()) {
    try {
      const { moves } = await loadMovements(null);
      statuses = await loadCreditStatuses(moves, today);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
  }
  const open = statuses.filter((s) => !s.settled);
  const done = statuses.filter((s) => s.settled).slice(0, 15);
  const people = owedByPerson(statuses);
  const total = people.reduce((s, p) => s + p.remaining, 0);

  return (
    <main className="container">
      <Nav current="/crediti" />
      <h1 className="page-title">Da ricevere</h1>
      <p className="page-lead">
        La cena pagata per tutti, il biglietto per un amico: segna chi ti deve dei soldi. Quando arriva un bonifico con il suo nome lo segno come restituito da solo e
        ti scrivo su Telegram; il lunedì ti ricordo chi deve ancora pagare.
      </p>
      {error && <div className="notice error">{error}</div>}
      {str("ok") && <div className="notice">Segnato. Te lo ricordo finché non arriva il bonifico.</div>}

      {people.length > 0 && (
        <div className="tiles">
          <div className="tile">
            <span className="tile-label">Ti devono</span>
            <span className="tile-value">{eur(total)}</span>
            <span className="tile-sub">
              {people.length} {people.length === 1 ? "persona" : "persone"}
            </span>
          </div>
          {people.slice(0, 3).map((p) => (
            <div key={p.person} className="tile">
              <span className="tile-label">{p.person}</span>
              <span className="tile-value">{eur(p.remaining)}</span>
              <span className="tile-sub">da {p.oldest} {p.oldest === 1 ? "giorno" : "giorni"}</span>
            </div>
          ))}
        </div>
      )}

      {open.length > 0 ? (
        <section className="card chart-card">
          <div className="chart-title">Da ricevere</div>
          <div className="tx-list">
            {open.map((s) => (
              <Row key={s.credit.id} s={s} />
            ))}
          </div>
        </section>
      ) : (
        !error && (
          <div className="card empty">
            <p>
              Nessuno ti deve soldi. Per segnarne una: in <Link href="/movimenti">Movimenti</Link> apri la spesa e scegli <strong>Anticipata per qualcuno</strong>, oppure
              aggiungila qui sotto.
            </p>
          </div>
        )
      )}

      <AddFold title="Aggiungi a mano" open={false}>
        <form className="form-grid" method="post" action="/api/credits">
          <input type="hidden" name="action" value="add" />
          <label>
            Chi te li deve
            <input name="person" required maxLength={60} placeholder="es. Marco Bianchi (come compare sul bonifico)" />
          </label>
          <label>
            Quanto (€)
            <input name="amount" required inputMode="decimal" placeholder="es. 25" />
          </label>
          <label>
            Quando
            <input name="date" type="date" defaultValue={today} />
          </label>
          <label>
            Nota (facoltativa)
            <input name="note" maxLength={140} placeholder="es. concerto" />
          </label>
          <button className="btn btn-primary" type="submit">Aggiungi</button>
        </form>
      </AddFold>

      {done.length > 0 && (
        <>
          <h2 className="section-head">Restituiti</h2>
          <section className="card chart-card">
            <div className="tx-list">
              {done.map((s) => (
                <Row key={s.credit.id} s={s} />
              ))}
            </div>
          </section>
        </>
      )}
      <p className="chart-note">
        Per riconoscere il bonifico scrivi il nome come lo mostra la banca (nome e cognome di solito bastano): basta che tutte le parole compaiano nella controparte o
        nella causale. Contanti o app di pagamento? Tocca <strong>Restituiti</strong>.
      </p>
    </main>
  );
}
