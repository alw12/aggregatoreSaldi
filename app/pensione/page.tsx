import Link from "next/link";
import { AddFold } from "@/app/add-fold";
import { Nav } from "@/app/nav";
import { Gain } from "@/app/detail-format";
import { CountUp } from "@/app/count-up";
import { ProjectionChart } from "./projection-chart";
import { DEFAULT_RETIRE_AGE, getPensionSettings, getPublicPension, listPensionFunds, type PensionFund, type PensionSettings, type PublicPension } from "@/lib/pension";
import { getPayslipSettings, listPayslips, type Payslip } from "@/lib/payslip-store";
import { regularSlips, usualNet } from "@/lib/payslip";
import { INFLATION, PAYOUT_YEARS, isTfr, projectionPath, projectPension, retirementMonth, tfrAt, TFR_REVALUATION } from "@/lib/pension-projection";
import { pensionMix } from "@/lib/pension-mix";
import { fundView, monthsUntil, summarizeFunds, untilLabel } from "@/lib/pension-calc";
import { fundPayoutTax, PENSION_CAP, pensionDeduction, publicPensionNet, SURCHARGES } from "@/lib/pension-tax";
import { todayRome } from "@/lib/history";

export const dynamic = "force-dynamic";

const eur = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" }).format(n);
const eur0 = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: "always" }).format(n);
const pct = (n: number) => `${Math.round(n * 100)}%`;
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
  let linkedFund: string | null = null;
  let loadError: string | null = null;
  try {
    [stored, pub, settings, slips, linkedFund] = await Promise.all([listPensionFunds(), getPublicPension(), getPensionSettings(), listPayslips(), getPayslipSettings().then((x) => x.pensionFundId)]);
  } catch (e) {
    loadError = e instanceof Error ? e.message : String(e);
  }
  const today = todayRome();
  const funds = stored.map((f) => fundView(f, today, f.id === linkedFund ? slips : []));
  // L'ultimo stipendio del mese: la tredicesima non è il netto di riferimento
  const lastSlip = regularSlips(slips).at(-1);
  const netToday = usualNet(slips) ?? 0;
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
  // Il TFR lasciato in azienda sta tra i fondi ma è un'altra cosa: si rivaluta e lo paga l'azienda
  const tfr = funds.filter((f) => isTfr(f.name) && !(f.monthly ?? 0));
  const inFund = s.value - tfr.reduce((t, f) => t + f.current, 0);
  const monthlyIn = funds.reduce((t, f) => t + (f.monthly ?? 0), 0);
  const mix = pensionMix(slips);
  const deduction = lastSlip ? pensionDeduction(slips, lastSlip.month.slice(0, 4)) : null;
  const path = projection ? projectionPath(projection, today, birthDate ? Number(birthDate.slice(0, 4)) : null) : null;
  const tfrLater = projection && tfr.length ? tfrAt(tfr.reduce((t, f) => t + f.current, 0), projection.months) : null;
  const retireAge = birthDate && projection ? Number(projection.retireMonth.slice(0, 4)) - Number(birthDate.slice(0, 4)) : null;
  // Il confronto al mese: il netto di oggi e le pensioni, sulla stessa scala
  const compareMax = Math.max(netToday, ...cases.map((c) => c.total));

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
        <section className="hero" aria-labelledby="pens-label">
          <span id="pens-label" className="hero-label">Da parte per la pensione</span>
          <div className="hero-value">
            <CountUp value={s.value} />
          </div>
          <div className="hero-chips">
            {tfr.length > 0 && inFund > 0 && <span className="chip">fondo {eur0(inFund)}</span>}
            {tfr.length > 0 && <span className="chip">TFR in azienda {eur0(s.value - inFund)}</span>}
            {monthlyIn > 0 && <span className="chip">+{eur0(monthlyIn)} al mese</span>}
            {s.gain !== null && s.contributed ? (
              <span className="chip">
                <Gain gain={s.gain} cost={s.contributed} />
              </span>
            ) : null}
            {retireAge !== null && projection && <span className="chip">pensione a {retireAge} anni, {untilLabel(projection.months)}</span>}
          </div>
        </section>
      )}

      {mix && (
        <section className="card chart-card pmix">
          <div className="chart-title">Ogni mese nel fondo</div>
          <div className="pmix-total">
            <span className="pmix-value">{eur(mix.total)}</span>
            <span className="pmix-sub">dal cedolino di {monthName(mix.month)}</span>
          </div>
          <div className="pmix-bar" role="img" aria-label={`Tu ${eur(mix.you)}, azienda ${eur(mix.employer)}, TFR ${eur(mix.tfr)}`}>
            {mix.you > 0 && <span className="pmix-you" style={{ flexGrow: mix.you }} />}
            {mix.employer > 0 && <span className="pmix-emp" style={{ flexGrow: mix.employer }} />}
            {mix.tfr > 0 && <span className="pmix-tfr" style={{ flexGrow: mix.tfr }} />}
          </div>
          <div className="pmix-legend">
            <div><span className="pmix-key pmix-you" aria-hidden />Tu <strong>{eur(mix.you)}</strong></div>
            <div><span className="pmix-key pmix-emp" aria-hidden />Azienda <strong>{eur(mix.employer)}</strong></div>
            <div><span className="pmix-key pmix-tfr" aria-hidden />TFR <strong>{eur(mix.tfr)}</strong></div>
          </div>
          <p className="chart-note" style={{ margin: "12px 0 0" }}>
            {mix.employer > 0 && (
              <>
                Per ogni euro che metti tu, l’azienda ne aggiunge <strong>{(mix.employer / Math.max(0.01, mix.you)).toLocaleString("it-IT", { maximumFractionDigits: 2 })}</strong>:
                circa <strong>{eur0(mix.employer * 12)} l’anno</strong> che senza il fondo non avresti.{" "}
              </>
            )}
            {deduction && (
              <>
                Nel {deduction.year} hai dedotto {eur0(deduction.deducted)} dal reddito: circa <strong>{eur0(deduction.saved)} di IRPEF in meno</strong>
                {deduction.savedProjected > deduction.saved && <> (a fine anno {eur0(deduction.savedProjected)})</>}, all’aliquota del {pct(deduction.rate)}.
                {deduction.room > 0 && <> Sotto il tetto di {eur0(PENSION_CAP)} restano {eur0(deduction.room)} deducibili.</>}
              </>
            )}
          </p>
        </section>
      )}

      {projection && path ? (
        <section className="card chart-card">
          <div className="chart-title">Fino alla pensione</div>
          <p className="chart-note">
            Da oggi a {monthName(projection.retireMonth)} verseresti altri {eur0(projection.paidIn)} ({eur(projection.monthly)} al mese, tredicesima compresa, partendo dai{" "}
            {eur0(projection.capital)} di oggi). Tre rendimenti ipotetici, netti di costi e tasse del fondo, in euro di oggi: non sono previsioni.
            La fascia è tra il più prudente e il più ottimista, la linea tratteggiata è quanto avrai versato.
          </p>
          <ProjectionChart points={path} rates={projection.scenarios.map((x) => x.rate)} />
          <div className="tiles pc-tiles" style={{ marginTop: 16 }}>
            {projection.scenarios.map((sc, k) => (
              <div key={sc.rate} className="tile">
                <span className="tile-label">
                  <span className={`pc-key ${["pc-low", "pc-mid", "pc-high"][k]}`} aria-hidden />
                  Al {pct(sc.rate)} l’anno
                </span>
                <span className="tile-value">{eur0(sc.real)}</span>
                <span className="tile-sub">
                  {eur0(sc.value)} nominali · circa {eur0(sc.payout)} al mese per {PAYOUT_YEARS} anni
                </span>
              </div>
            ))}
            {tfrLater && (
              <div className="tile">
                <span className="tile-label">TFR in azienda</span>
                <span className="tile-value">{eur0(tfrLater.real)}</span>
                <span className="tile-sub">
                  {eur0(tfrLater.value)} nominali, rivalutato del {(TFR_REVALUATION * 100).toLocaleString("it-IT")}% l’anno; lo paga l’azienda quando lasci il lavoro
                </span>
              </div>
            )}
          </div>
        </section>
      ) : (
        <p className="chart-note">
          {funds.some((f) => (f.monthly ?? 0) > 0)
            ? "Inserisci la data di nascita qui sotto, o la stima INPS con la data di inizio, per vedere quanto potrebbe valere il fondo."
            : "Serve un fondo con il versamento mensile per la proiezione."}
        </p>
      )}

      {cases.length > 0 && (
        <section className="card chart-card">
          <div className="chart-title">Quanto avrai al mese</div>
          <p className="chart-note">
            Netto al mese: pensione INPS{pubGross ? " (stimata lorda, qui al netto delle tasse)" : ""} più la rendita del fondo nello scenario al{" "}
            {pct(projection?.scenarios[1].rate ?? 0.03)}, in euro di oggi{lastSlip ? ", accanto al tuo stipendio netto (media degli ultimi tre cedolini)" : ""}.
          </p>
          <div className="pcmp">
            {lastSlip && (
              <div className="pcmp-row">
                <span className="pcmp-label">Stipendio di oggi</span>
                <div className="pcmp-track">
                  <span className="pcmp-seg pcmp-today" style={{ width: `${(netToday / compareMax) * 100}%` }} />
                </div>
                <span className="pcmp-value">{eur0(netToday)}</span>
              </div>
            )}
            {cases.map((c) => (
              <div key={c.key} className="pcmp-row">
                <span className="pcmp-label">
                  {c.label}
                  <small>da {monthName(c.from)}</small>
                </span>
                <div className="pcmp-track">
                  <span className="pcmp-seg pcmp-inps" style={{ width: `${(c.inps / compareMax) * 100}%` }} title={`INPS ${eur0(c.inps)}`} />
                  {c.fund > 0 && <span className="pcmp-seg pcmp-fund" style={{ width: `${(c.fund / compareMax) * 100}%` }} title={`Fondo ${eur0(c.fund)}`} />}
                </div>
                <span className="pcmp-value">
                  {eur0(c.total)}
                  {lastSlip && <small>{Math.round((c.total / netToday) * 100)}% di oggi</small>}
                </span>
              </div>
            ))}
          </div>
          <div className="pmix-legend" style={{ marginTop: 12 }}>
            <div><span className="pmix-key pcmp-inps" aria-hidden />INPS</div>
            <div><span className="pmix-key pcmp-fund" aria-hidden />Fondo{cases[0].tax !== null && <> (tassato al {pct(cases[0].tax)})</>}</div>
            {lastSlip && <div><span className="pmix-key pcmp-today" aria-hidden />Stipendio netto</div>}
          </div>
        </section>
      )}

      {funds.length > 0 && (
        <>
          <h2 className="section-head">I tuoi fondi</h2>
          <section className="card bank">
            {funds.map((f) => (
              <div key={f.id} className="account">
                <div>
                  <div className="account-label">
                    {f.name}
                    {isTfr(f.name) && !(f.monthly ?? 0) && <span className="badge">TFR</span>}
                  </div>
                  <div className="account-iban">
                    {f.paid !== null && f.paid > 0 ? <>Versati {eur(f.paid)}, <Gain gain={f.current - f.paid} cost={f.paid} /></> : <>Aggiornato il {when(f.updatedAt)}</>}
                    {f.monthly ? <> · {eur(f.monthly)} al mese</> : null}
                  </div>
                  {f.payments > 0 && (
                    <div className="account-iban estimate">
                      Stima: {f.payments === 1 ? "1 versamento" : `${f.payments} versamenti`} da {eur(f.monthly ?? 0)} sommati dopo il {day(f.asOf ?? f.updatedAt.slice(0, 10))}. Aggiorna il valore con l’estratto conto.
                    </div>
                  )}
                  {f.pending > 0 && <div className="account-iban estimate">In arrivo {eur(f.pending)}: già trattenuti nei cedolini usciti dopo il {day(f.asOf ?? f.updatedAt.slice(0, 10))}, il fondo li mostra dopo qualche settimana.</div>}
                  {f.note && <div className="account-iban">{f.note}</div>}
                </div>
                <div style={{ textAlign: "right" }}>
                  <div className="amount">{(f.payments > 0 || f.pending > 0) && "≈ "}{eur(f.current)}</div>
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
        </>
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
            a valore e versato, finché non aggiorni il valore con l’estratto conto. Il TFR lasciato in azienda va con un nome che contiene “TFR” e senza versamento mensile.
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

      <details className="card add-fold" open={!pub}>
        <summary>
          <span className="add-plus" aria-hidden />
          <span className="form-title">{pub ? "Aggiorna la stima INPS" : "Aggiungi la stima INPS"}</span>
        </summary>
        <div className="add-body">
          <form key={pub?.updatedAt ?? "pub"} className="form-grid" method="post" action="/api/pension">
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
        </div>
      </details>

      <details className="card add-fold" open={!birthDate && !pub}>
        <summary>
          <span className="add-plus" aria-hidden />
          <span className="form-title">Data di nascita ed età di pensionamento</span>
        </summary>
        <div className="add-body">
          <form key={`${birthDate}-${settings.retireAge}`} className="form-grid" method="post" action="/api/pension">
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
        </div>
      </details>

      {projection && (
        <p className="fineprint">
          Versamenti costanti (senza aumenti di stipendio), inflazione al {pct(INFLATION)} per i valori in euro di oggi, capitale
          diviso in {PAYOUT_YEARS} anni senza interessi: solo un ordine di grandezza. La rendita vera dipende dai coefficienti del fondo e dalle tasse
          (dal 15% al 9%).
          {pubGross && <> Il netto INPS è stimato con l’IRPEF di oggi su 13 mensilità, la detrazione per i pensionati e addizionali medie del {pct(SURCHARGES)}.</>}
        </p>
      )}
    </main>
  );
}
