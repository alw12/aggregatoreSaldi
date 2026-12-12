import Link from "next/link";
import { AddFold } from "@/app/add-fold";
import { headers } from "next/headers";
import { Nav } from "@/app/nav";
import { getAlternatives, listDebts, type Debt } from "@/lib/debts";
import { DEFAULT_ALTERNATIVES, debtFigures, debtOwed, type Alternative } from "@/lib/loan";
import { todayRome } from "@/lib/history";
import { LoanContractView } from "./loan-contract";
import { psuHeadersFrom } from "@/lib/data";
import { loadMovements } from "@/lib/transactions";
import { LoanPlan } from "./loan-plan";

export const dynamic = "force-dynamic";

const eur = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" }).format(n);
const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("it-IT", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const it = (n: number) => String(n).replace(".", ",");

/** Debiti: sottratti dal patrimonio netto, con un contatore separato in panoramica. */
export default async function DebtsPage({ searchParams }: PageProps<"/debiti">) {
  const sp = await searchParams;
  const error = typeof sp.error === "string" ? sp.error : null;
  const editId = typeof sp.edit === "string" ? sp.edit : null;

  let debts: Debt[] = [];
  let alternatives: Alternative[] = DEFAULT_ALTERNATIVES;
  let loadError: string | null = null;
  const today = todayRome();
  try {
    // Legge i movimenti (cache di 6 ore) per scalare le rate passate prima di mostrare gli importi
    await loadMovements(psuHeadersFrom(await headers())).catch(() => null);
    [debts, alternatives] = await Promise.all([listDebts(), getAlternatives()]);
  } catch (e) {
    loadError = e instanceof Error ? e.message : String(e);
  }
  // Il totale è quello che pesa sul patrimonio: con il contratto il capitale residuo
  const total = debts.reduce((s, d) => s + debtOwed(d, today), 0);
  const editing = editId ? debts.find((d) => d.id === editId) ?? null : null;

  return (
    <main className="container">
      <Nav current="/debiti" />
      <h1 className="page-title">Debiti</h1>
      <p className="page-lead">Vengono sottratti dal patrimonio netto e in panoramica hanno un contatore a parte. Per i prestiti con i numeri del contratto conta il capitale residuo (quanto chiuderesti oggi), non la somma delle rate che restano.</p>

      {error && <div className="notice error">{error}</div>}
      {loadError && <div className="notice error">{loadError}</div>}

      <section className="card bank">
        <div className="bank-head">
          <div className="bank-name">Da restituire</div>
          {debts.length > 0 && <div className="bank-sum">{eur(total)}</div>}
        </div>
        {debts.length === 0 && <p className="bank-meta">Nessun debito registrato.</p>}
        {debts.map((d) => (
          <div key={d.id} className="account">
            <div>
              <div className="account-label">{d.name}</div>
              {(d.dueDate || d.note || d.installment) && (
                <div className="account-iban">
                  {d.installment ? <>{eur(d.installment)} al mese{d.rate != null ? `, TAEG ${it(d.rate)}%` : ""}</> : null}
                  {d.dueDate && <>{d.installment ? ", " : ""}entro il {day(d.dueDate)}</>}
                  {d.note && <>{d.dueDate || d.installment ? ". " : ""}{d.note}</>}
                </div>
              )}
              {d.loan && (() => {
                const f = debtFigures(d, today);
                return (
                  <div className="account-iban">
                    Capitale residuo {eur(f.capitalLeft ?? 0)}, {f.paid} rate pagate e {f.monthsLeft} da pagare
                    {f.taeg != null ? `, costo effettivo ${it(f.taeg)}%` : ""}
                  </div>
                );
              })()}
              {d.autoPay && (
                <div className="account-iban">
                  Rata scalata in automatico{d.autoPay.last ? `, ultima il ${day(d.autoPay.last)}` : ` quando passa sul conto (dal ${day(d.autoPay.since)})`}
                </div>
              )}
            </div>
            <div style={{ textAlign: "right" }}>
              <div className="amount">{eur(debtOwed(d, today))}</div>
              {d.loan && Math.abs(debtOwed(d, today) - d.amount) >= 0.01 && <div className="account-iban">rate rimaste {eur(d.amount)}</div>}
              <div className="row-actions">
                <Link className="btn btn-ghost" href={`/debiti?edit=${d.id}#modulo`}>Modifica</Link>
                <form method="post" action="/api/debts" style={{ display: "inline" }}>
                  <input type="hidden" name="action" value="delete" />
                  <input type="hidden" name="id" value={d.id} />
                  <button className="btn btn-ghost danger" type="submit">Elimina</button>
                </form>
              </div>
            </div>
          </div>
        ))}
      </section>

      {debts
        .filter((d) => d.loan)
        .map((d) => (
          <LoanContractView key={d.id} id={d.id} name={d.name} loan={d.loan!} today={today} alternatives={alternatives} />
        ))}

      {debts
        .filter((d) => !d.loan && d.installment && d.amount > 0)
        .map((d) => (
          <LoanPlan key={d.id} name={d.name} balance={d.amount} installment={d.installment!} rate={d.rate ?? null} />
        ))}

      <AddFold title={editing ? `Modifica ${editing.name}` : "Registra un debito"} open={!!editing || debts.length === 0}>
        <form key={editing?.id ?? "new"} className="form-grid" method="post" action="/api/debts">
          {editing && <input type="hidden" name="id" value={editing.id} />}
          <label>
            A chi o per cosa
            <input name="name" required placeholder="es. Prestito da Marco" defaultValue={editing?.name} />
          </label>
          <label>
            Importo da restituire in €
            <input name="amount" inputMode="decimal" placeholder="es. 500 (vuoto: lo calcolo dal contratto)" defaultValue={editing ? it(editing.amount) : undefined} />
          </label>
          <label>
            Da restituire entro (facoltativo)
            <input name="dueDate" type="date" defaultValue={editing?.dueDate ?? undefined} />
          </label>
          <label>
            Rata mensile in € (facoltativa, per i prestiti)
            <input name="installment" inputMode="decimal" placeholder="es. 185,40" defaultValue={editing?.installment ? it(editing.installment) : undefined} />
          </label>
          <label>
            TAEG in % (facoltativo, è scritto sul contratto)
            <input name="rate" inputMode="decimal" placeholder="es. 9,9" defaultValue={editing?.rate != null ? it(editing.rate) : undefined} />
          </label>
          <p className="form-hint">Con rata e TAEG vedi quando finisci di pagare e quanto risparmi restituendo prima.</p>
          <label className="check">
            <input type="checkbox" name="autoPay" defaultChecked={!!editing?.autoPay} />
            Scala la rata dal debito quando passa sul conto
          </label>
          <p className="form-hint">Riconosco l’addebito dall’importo esatto della rata, una volta al mese. Contano le rate da oggi: scrivi l’importo che resta adesso.</p>
          <details className="group" open={!!editing?.loan}>
            <summary>Numeri del contratto (per piano d’ammortamento, TAN e TAEG veri)</summary>
            <div className="form-grid" style={{ marginTop: 8 }}>
              <p className="form-hint">Li trovi nel SECCI o nel contratto. Con questi calcolo il piano rata per rata, il capitale residuo vero e il costo effettivo; l’importo sopra può restare la somma delle rate (se lo lasci vuoto lo calcolo io).</p>
              <label>
                Capitale finanziato in € (compresa la polizza)
                <input name="loanCapital" inputMode="decimal" placeholder="es. 10.200" defaultValue={editing?.loan ? it(editing.loan.capital) : undefined} />
              </label>
              <label>
                Durata in mesi
                <input name="loanMonths" inputMode="numeric" placeholder="es. 48" defaultValue={editing?.loan?.months} />
              </label>
              <label>
                Rata base in € (capitale + interessi)
                <input name="loanInstallment" inputMode="decimal" placeholder="es. 276,82" defaultValue={editing?.loan ? it(editing.loan.installment) : undefined} />
              </label>
              <label>
                Spese d’incasso per rata in €
                <input name="loanFee" inputMode="decimal" placeholder="es. 5" defaultValue={editing?.loan ? it(editing.loan.collectionFee) : undefined} />
              </label>
              <label>
                Data della prima rata
                <input name="loanFirstDue" type="date" defaultValue={editing?.loan?.firstDue} />
              </label>
              <label>
                Giorno dell’addebito (facoltativo)
                <input name="loanDueDay" inputMode="numeric" placeholder="es. 30" defaultValue={editing?.loan?.dueDay ?? undefined} />
              </label>
              <label>
                TAEG dichiarato in % (facoltativo)
                <input name="loanTaeg" inputMode="decimal" placeholder="es. 15,62" defaultValue={editing?.loan?.declaredTaeg != null ? it(editing.loan.declaredTaeg) : undefined} />
              </label>
              <label>
                Premio della polizza in € (facoltativo, se finanziato)
                <input name="loanPremium" inputMode="decimal" placeholder="es. 612" defaultValue={editing?.loan?.insurancePremium != null ? it(editing.loan.insurancePremium) : undefined} />
              </label>
              <label>
                Di cui commissione dell’intermediario in € (facoltativo)
                <input name="loanPremiumFee" inputMode="decimal" placeholder="es. 271,67" defaultValue={editing?.loan?.insuranceFee != null ? it(editing.loan.insuranceFee) : undefined} />
              </label>
              <label>
                Spese di rimborso del premio in € (facoltativo)
                <input name="loanRefundCost" inputMode="decimal" placeholder="es. 40" defaultValue={editing?.loan?.insuranceRefundCost != null ? it(editing.loan.insuranceRefundCost) : undefined} />
              </label>
            </div>
          </details>
          <label>
            Nota (facoltativo)
            <input name="note" maxLength={300} placeholder="es. 50 € al mese" defaultValue={editing?.note ?? undefined} />
          </label>
          <button className="btn btn-primary" type="submit">Salva</button>
          {editing && <Link className="btn btn-ghost" href="/debiti">Annulla</Link>}
        </form>
      </AddFold>

      {debts.some((d) => d.loan) && (
        <details className="card add-fold">
          <summary>
            <span className="add-plus" aria-hidden />
            <span className="form-title">Rendimenti attesi (estinguere o investire)</span>
          </summary>
          <form className="form-grid add-body" method="post" action="/api/debts">
            <input type="hidden" name="action" value="alternatives" />
            <p className="form-hint">Rendimento lordo annuo che ti aspetti da ogni alternativa; le tasse (26% o 12,5% per i buoni) le tolgo io.</p>
            {alternatives.map((a) => (
              <label key={a.key}>
                {a.label} (% lordo)
                <input name={`gross:${a.key}`} inputMode="decimal" defaultValue={it(a.gross)} />
              </label>
            ))}
            <button className="btn btn-primary" type="submit">Salva</button>
          </form>
        </details>
      )}
    </main>
  );
}
