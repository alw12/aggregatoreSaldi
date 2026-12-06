import Link from "next/link";
import { Nav } from "@/app/nav";
import { Gain } from "@/app/detail-format";
import { getPublicPension, listPensionFunds, type PensionFund, type PublicPension } from "@/lib/pension";
import { fundView, monthsUntil, summarizeFunds, untilLabel } from "@/lib/pension-calc";
import { todayRome } from "@/lib/history";

export const dynamic = "force-dynamic";

const eur = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" }).format(n);
const it = (n: number | null) => (n !== null ? String(n).replace(".", ",") : undefined);
const round = (n: number) => Math.round(n * 100) / 100;
const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("it-IT", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const when = (iso: string) => new Intl.DateTimeFormat("it-IT", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/Rome" }).format(new Date(iso));
const monthName = (ym: string) => new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("it-IT", { month: "long", year: "numeric", timeZone: "UTC" });

/** Previdenza: fondi pensione (valore a parte, non nel patrimonio netto) e stima della pensione pubblica. */
export default async function PensionPage({ searchParams }: PageProps<"/pensione">) {
  const sp = await searchParams;
  const error = typeof sp.error === "string" ? sp.error : null;
  const editId = typeof sp.edit === "string" ? sp.edit : null;

  let stored: PensionFund[] = [];
  let pub: PublicPension | null = null;
  let loadError: string | null = null;
  try {
    [stored, pub] = await Promise.all([listPensionFunds(), getPublicPension()]);
  } catch (e) {
    loadError = e instanceof Error ? e.message : String(e);
  }
  const today = todayRome();
  const funds = stored.map((f) => fundView(f, today));
  const s = summarizeFunds(funds);
  const editing = editId ? funds.find((f) => f.id === editId) ?? null : null;

  return (
    <main className="container">
      <Nav current="/pensione" />
      <h1 className="page-title">Pensione</h1>
      <p className="page-lead">
        Il fondo pensione con il valore dell’ultimo estratto conto e la pensione pubblica stimata. Sono soldi bloccati fino alla pensione:
        non vengono sommati al patrimonio netto.
      </p>

      {error && <div className="notice error">{error}</div>}
      {loadError && <div className="notice error">{loadError}</div>}

      {funds.length > 0 && (
        <section className="card bank">
          <div className="bank-head">
            <div>
              <div className="bank-name">Fondi pensione</div>
              <div className="bank-meta">
                {funds.length} {funds.length === 1 ? "fondo" : "fondi"}
                {s.contributed !== null && <>, versati {eur(s.contributed)}{funds.some((f) => f.paid === null) && " (solo dove lo sai)"}</>}
              </div>
            </div>
            <div className="bank-sum">
              {eur(s.value)}
              {s.gain !== null && s.contributed ? (
                <div className="gain gain-pct">
                  <Gain gain={s.gain} cost={s.contributed} />
                </div>
              ) : null}
            </div>
          </div>
          {funds.map((f) => (
            <div key={f.id} className="account">
              <div>
                <div className="account-label">{f.name}</div>
                <div className="account-iban">
                  {f.paid !== null && f.paid > 0 ? <>Versati {eur(f.paid)}, <Gain gain={f.current - f.paid} cost={f.paid} /></> : <>Aggiornato il {when(f.updatedAt)}</>}
                  {f.monthly ? <> · {eur(f.monthly)} al mese</> : null}
                </div>
                {f.payments > 0 && (
                  <div className="account-iban estimate">
                    Stima: {f.payments === 1 ? "1 versamento" : `${f.payments} versamenti`} da {eur(f.monthly ?? 0)} sommati dopo il {day(f.asOf ?? f.updatedAt.slice(0, 10))}. Aggiorna il valore con l’estratto conto.
                  </div>
                )}
                {f.note && <div className="account-iban">{f.note}</div>}
              </div>
              <div style={{ textAlign: "right" }}>
                <div className="amount">{f.payments > 0 && "≈ "}{eur(f.current)}</div>
                <div className="row-actions">
                  <Link className="btn btn-ghost" href={`/pensione?edit=${f.id}`}>Modifica</Link>
                  <form method="post" action="/api/pension" style={{ display: "inline" }}>
                    <input type="hidden" name="action" value="delete" />
                    <input type="hidden" name="id" value={f.id} />
                    <button className="btn btn-ghost danger" type="submit">Elimina</button>
                  </form>
                </div>
              </div>
            </div>
          ))}
        </section>
      )}

      {funds.length === 0 && !loadError && (
        <div className="card empty">
          <p>Nessun fondo pensione. Aggiungilo qui sotto con il valore della posizione dall’ultimo estratto conto.</p>
        </div>
      )}

      <form key={editing?.id ?? "new"} className="card form-grid" method="post" action="/api/pension" style={{ marginTop: 14 }}>
        <div className="form-title">{editing ? `Modifica ${editing.name}` : "Aggiungi un fondo pensione"}</div>
        {editing && <input type="hidden" name="id" value={editing.id} />}
        <label>
          Nome
          <input name="name" required maxLength={120} placeholder="es. Cometa, comparto Crescita" defaultValue={editing?.name} />
        </label>
        <label>
          Valore della posizione in €
          <input name="value" required inputMode="decimal" placeholder="es. 12.480,35" defaultValue={it(editing ? round(editing.current) : null)} />
        </label>
        <label>
          Totale versato in € (facoltativo)
          <input name="contributed" inputMode="decimal" placeholder="tuoi, del datore e TFR" defaultValue={it(editing?.paid != null ? round(editing.paid) : null)} />
        </label>
        <label>
          Versamento mensile in € (facoltativo)
          <input name="monthly" inputMode="decimal" placeholder="tuo + datore + TFR, es. 260,69" defaultValue={it(editing?.monthly ?? null)} />
        </label>
        <label>
          Data dell’ultimo versamento
          <input name="asOf" type="date" max={today} defaultValue={editing?.lastPayment ?? today} />
        </label>
        <p className="chart-note" style={{ margin: 0 }}>
          Valore e versato si riferiscono a questa data. Con il versamento mensile, ogni mese in questo giorno si sommano da soli
          a valore e versato, finché non aggiorni il valore con l’estratto conto.
        </p>
        <label>
          Nota (facoltativo)
          <input name="note" maxLength={300} placeholder="es. comparto, contributo del datore" defaultValue={editing?.note ?? undefined} />
        </label>
        <button className="btn btn-primary" type="submit">Salva</button>
        {editing && <Link className="btn btn-ghost" href="/pensione">Annulla</Link>}
      </form>

      <h2 className="section-head">Pensione pubblica</h2>
      {pub ? (
        <section className="card bank">
          <div className="account">
            <div>
              <div className="account-label">Assegno mensile stimato</div>
              <div className="account-iban">
                Da {monthName(pub.from)}, {untilLabel(monthsUntil(pub.from, today))}
              </div>
              <div className="account-iban">
                Stima del {when(pub.updatedAt)}
                {pub.note && <> · {pub.note}</>}
              </div>
            </div>
            <div style={{ textAlign: "right" }}>
              <div className="amount">{eur(pub.monthly)}</div>
              <form method="post" action="/api/pension" className="row-actions">
                <input type="hidden" name="action" value="delete-public" />
                <button className="btn btn-ghost danger" type="submit">Elimina</button>
              </form>
            </div>
          </div>
        </section>
      ) : (
        <p className="chart-note">
          Su inps.it, servizio “La mia pensione futura”, trovi l’assegno mensile stimato e da quando: inseriscili qui sotto.
        </p>
      )}

      <form key={pub?.updatedAt ?? "pub"} className="card form-grid" method="post" action="/api/pension" style={{ marginTop: 14 }}>
        <div className="form-title">{pub ? "Aggiorna la stima" : "Aggiungi la stima"}</div>
        <input type="hidden" name="action" value="save-public" />
        <label>
          Assegno mensile in €
          <input name="monthly" required inputMode="decimal" placeholder="es. 1.650" defaultValue={it(pub?.monthly ?? null)} />
        </label>
        <label>
          Da quando
          <input name="from" type="month" required defaultValue={pub?.from} />
        </label>
        <label>
          Nota (facoltativo)
          <input name="note" maxLength={300} placeholder="es. netto, scenario base INPS" defaultValue={pub?.note ?? undefined} />
        </label>
        <button className="btn btn-primary" type="submit">Salva</button>
      </form>
    </main>
  );
}
