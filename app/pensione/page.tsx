import Link from "next/link";
import { AddFold } from "@/app/add-fold";
import { Nav } from "@/app/nav";
import { Gain } from "@/app/detail-format";
import { DEFAULT_RETIRE_AGE, getPensionSettings, getPublicPension, listPensionFunds, type PensionFund, type PensionSettings, type PublicPension } from "@/lib/pension";
import { listPayslips, type Payslip } from "@/lib/payslip-store";
import { INFLATION, PAYOUT_YEARS, projectPension, retirementMonth } from "@/lib/pension-projection";
import { fundView, monthsUntil, summarizeFunds, untilLabel } from "@/lib/pension-calc";
import { fundPayoutTax, publicPensionNet, SURCHARGES } from "@/lib/pension-tax";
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
  let settings: PensionSettings = { birthDate: null, retireAge: DEFAULT_RETIRE_AGE };
  let slips: Payslip[] = [];
  let loadError: string | null = null;
  try {
    [stored, pub, settings, slips] = await Promise.all([listPensionFunds(), getPublicPension(), getPensionSettings(), listPayslips()]);
  } catch (e) {
    loadError = e instanceof Error ? e.message : String(e);
  }
  const today = todayRome();
  const funds = stored.map((f) => fundView(f, today));
  const lastSlip = slips.at(-1);
  const birthDate = settings.birthDate ?? slips.findLast((p) => p.birthDate)?.birthDate ?? null;
  const retireMonth = retirementMonth(birthDate, settings.retireAge, pub?.from ?? null);
  const projection = retireMonth ? projectPension(funds, retireMonth, today) : null;
  const pubGross = pub ? pub.gross !== false : false;
  const pubNet = pub ? publicPensionNet(pub) : null;
  // Per vecchiaia e anticipata: netto INPS più rendita del fondo nello scenario intermedio, tassata a parte (15%, fino al 9% dopo 35 anni)
  const cases = pub
    ? [
        { key: "old", label: "Vecchiaia", from: pub.from, monthly: pub.monthly },
        ...(pub.early ? [{ key: "early", label: "Anticipata", from: pub.early.from, monthly: pub.early.monthly }] : []),
      ].map((c) => {
        const pr = projectPension(funds, c.from, today);
        const tax = pr ? fundPayoutTax(pr.months / 12) : null;
        const fund = pr && tax !== null ? pr.scenarios[1].payout * (1 - tax) : 0;
        const inps = publicPensionNet(pub, c.monthly);
        return { ...c, inps, fund, tax, total: inps + fund };
      })
    : [];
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
                  <Link className="btn btn-ghost" href={`/pensione?edit=${f.id}#modulo`}>Modifica</Link>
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

      <AddFold title={editing ? `Modifica ${editing.name}` : "Aggiungi un fondo pensione"} open={!!editing || funds.length === 0}>
        <form key={editing?.id ?? "new"} className="form-grid" method="post" action="/api/pension">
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
      </AddFold>

      <h2 className="section-head">Pensione pubblica</h2>
      {pub ? (
        <section className="card bank">
          <div className="account">
            <div>
              <div className="account-label">{pub.early ? "Pensione di vecchiaia" : "Assegno mensile stimato"}</div>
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
              <div className="gain gain-pct">{pubGross ? <>lordi · circa {eur(pubNet!)} netti</> : "netti"}</div>
              <form method="post" action="/api/pension" className="row-actions">
                <input type="hidden" name="action" value="delete-public" />
                <button className="btn btn-ghost danger" type="submit">Elimina</button>
              </form>
            </div>
          </div>
          {pub.early && (
            <div className="account">
              <div>
                <div className="account-label">Pensione anticipata</div>
                <div className="account-iban">
                  Da {monthName(pub.early.from)}, {untilLabel(monthsUntil(pub.early.from, today))}
                </div>
              </div>
              <div style={{ textAlign: "right" }}>
                <div className="amount">{eur(pub.early.monthly)}</div>
                <div className="gain gain-pct">{pubGross ? <>lordi · circa {eur(publicPensionNet(pub, pub.early.monthly))} netti</> : "netti"}</div>
              </div>
            </div>
          )}
        </section>
      ) : (
        <p className="chart-note">
          Su inps.it, servizio “La mia pensione futura”, trovi l’assegno mensile stimato e da quando, per la pensione di vecchiaia e per
          l’anticipata: inseriscili qui sotto.
        </p>
      )}

      <form key={pub?.updatedAt ?? "pub"} className="card form-grid" method="post" action="/api/pension" style={{ marginTop: 14 }}>
        <div className="form-title">{pub ? "Aggiorna la stima" : "Aggiungi la stima"}</div>
        <input type="hidden" name="action" value="save-public" />
        <label>
          Vecchiaia: assegno mensile in €
          <input name="monthly" required inputMode="decimal" placeholder="es. 1.650" defaultValue={it(pub?.monthly ?? null)} />
        </label>
        <label>
          Vecchiaia: da quando
          <input name="from" type="month" required defaultValue={pub?.from} />
        </label>
        <label>
          Anticipata: assegno mensile in € (facoltativo)
          <input name="earlyMonthly" inputMode="decimal" placeholder="es. 1.300" defaultValue={it(pub?.early?.monthly ?? null)} />
        </label>
        <label>
          Anticipata: da quando
          <input name="earlyFrom" type="month" defaultValue={pub?.early?.from} />
        </label>
        <label>
          L’importo è
          <select name="gross" defaultValue={pub?.gross === false ? "net" : "gross"}>
            <option value="gross">Lordo (come lo dà INPS)</option>
            <option value="net">Netto</option>
          </select>
        </label>
        <label>
          Nota (facoltativo)
          <input name="note" maxLength={300} placeholder="es. scenario base INPS" defaultValue={pub?.note ?? undefined} />
        </label>
        <button className="btn btn-primary" type="submit">Salva</button>
      </form>
      <h2 className="section-head">Proiezione alla pensione</h2>
      {projection ? (
        <section className="card chart-card">
          <p className="chart-note">
            Da oggi a {monthName(projection.retireMonth)} ({untilLabel(projection.months)}) verseresti altri {eur(projection.paidIn)}, con{" "}
            {eur(projection.monthly)} al mese come oggi, partendo dai {eur(projection.capital)} dei fondi con versamento mensile. Tre rendimenti
            ipotetici, netti di costi e tasse del fondo: non sono previsioni.
          </p>
          <div className="tiles" style={{ marginBottom: 8 }}>
            {projection.scenarios.map((sc) => (
              <div key={sc.rate} className="tile">
                <span className="tile-label">Al {Math.round(sc.rate * 100)}% l’anno</span>
                <span className="tile-value">{eur(sc.real)}</span>
                <span className="tile-sub">
                  in euro di oggi ({eur(sc.value)} nominali) · circa {eur(sc.payout)} al mese per {PAYOUT_YEARS} anni
                </span>
              </div>
            ))}
          </div>
          {cases.length > 0 && (
            <>
              <p className="chart-note" style={{ margin: "4px 0 8px" }}>
                Netto al mese con la pensione INPS{pubGross ? " (stimata lorda, qui al netto delle tasse)" : ""} e la rendita del fondo nello scenario al{" "}
                {Math.round(projection.scenarios[1].rate * 100)}%{lastSlip ? <>, rispetto al tuo netto di oggi ({eur(lastSlip.net)})</> : null}:
              </p>
              <div className="tiles" style={{ marginBottom: 8 }}>
                {cases.map((c) => (
                  <div key={c.key} className="tile">
                    <span className="tile-label">{c.label}, da {monthName(c.from)}</span>
                    <span className="tile-value">{eur(c.total)}</span>
                    <span className="tile-sub">
                      INPS {eur(c.inps)} + fondo {eur(c.fund)}
                      {c.tax !== null && <> (tassato al {Math.round(c.tax * 100)}%)</>}
                      {lastSlip && <> · {Math.round((c.total / lastSlip.net) * 100)}% del netto di oggi</>}
                    </span>
                  </div>
                ))}
              </div>
            </>
          )}
          {!pub && lastSlip && (
            <p className="chart-note" style={{ marginBottom: 0 }}>
              Aggiungi la stima INPS per confrontare la pensione con il tuo netto di oggi ({eur(lastSlip.net)}).
            </p>
          )}
          <p className="fineprint" style={{ margin: "10px 0 0" }}>
            Versamenti costanti (senza aumenti di stipendio), inflazione al {Math.round(INFLATION * 100)}% per i valori in euro di oggi, capitale
            diviso in {PAYOUT_YEARS} anni senza interessi: solo un ordine di grandezza. La rendita vera dipende dai coefficienti del fondo e dalle tasse
            (dal 15% al 9%). Il TFR in azienda e i fondi senza versamento mensile restano fuori.
            {pubGross && <> Il netto INPS è stimato con l’IRPEF di oggi su 13 mensilità, la detrazione per i pensionati e addizionali medie del {Math.round(SURCHARGES * 100)}%.</>}
          </p>
        </section>
      ) : (
        <p className="chart-note">
          {funds.some((f) => (f.monthly ?? 0) > 0)
            ? "Inserisci la data di nascita qui sotto, o la stima INPS con la data di inizio, per vedere quanto potrebbe valere il fondo."
            : "Serve un fondo con il versamento mensile per la proiezione."}
        </p>
      )}

      <form key={`${birthDate}-${settings.retireAge}`} className="card form-grid" method="post" action="/api/pension" style={{ marginTop: 14 }}>
        <div className="form-title">Dati per la proiezione</div>
        <input type="hidden" name="action" value="save-settings" />
        <label>
          Data di nascita{!settings.birthDate && birthDate ? " (dal cedolino)" : ""}
          <input name="birthDate" type="date" max={today} defaultValue={birthDate ?? undefined} />
        </label>
        <label>
          Età di pensionamento
          <input name="retireAge" type="number" min={50} max={75} required defaultValue={settings.retireAge} />
        </label>
        {pub && <p className="chart-note" style={{ margin: 0 }}>C’è la stima INPS: la proiezione usa la sua data di inizio ({monthName(pub.from)}).</p>}
        <button className="btn btn-primary" type="submit">Salva</button>
      </form>
    </main>
  );
}
