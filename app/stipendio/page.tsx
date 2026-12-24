import Link from "next/link";
import { headers } from "next/headers";
import { Nav } from "@/app/nav";
import { Delta } from "@/app/delta";
import { Icon } from "@/app/icons";
import { HeroCard, RowFold, StackBar } from "@/app/screen-ui";
import { TrendChart } from "@/app/trend-chart";
import { byEmployer, employerPension, extraOfId, findCredit, grossLooksDoubled, payslipId, pensionInflow, prettyName, regularSlips, type Payslip } from "@/lib/payslip";
import { psuHeadersFrom } from "@/lib/data";
import { hasStore, listSessions } from "@/lib/store";
import { loadMovements } from "@/lib/transactions";
import type { Movement } from "@/lib/flows";
import { getPayslipSettings, listPayslipPdfs, listPayslips, type PayslipPdfMeta, type PayslipSettings } from "@/lib/payslip-store";
import { listPensionFunds, type PensionFund } from "@/lib/pension";
import { mealVoucherSummary } from "@/lib/meal-vouchers";
import { OpenPayslip, PayslipViewer, type PayslipDoc } from "./payslip-viewer";
import { MealChart } from "./meal-chart";
import { AddFold } from "@/app/add-fold";
import { isSalary } from "@/lib/salary";
import { nextSalary } from "@/lib/next-pay";
import { todayRome } from "@/lib/history";
import { displayParty } from "@/lib/party";

export const dynamic = "force-dynamic";

const eur = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" }).format(n);
const num = (n: number) => new Intl.NumberFormat("it-IT", { maximumFractionDigits: 1 }).format(n);
const monthLabel = (ym: string) => new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("it-IT", { month: "long", year: "numeric", timeZone: "UTC" });
/** "dicembre 2026", oppure "tredicesima 2026" per le mensilità aggiuntive (dalla chiave del cedolino, payslipId). */
const slipLabel = (id: string) => {
  const extra = extraOfId(id);
  return extra ? `${extra} ${id.slice(0, 4)}` : monthLabel(id);
};
const labelOf = (p: Payslip) => slipLabel(payslipId(p));
const fullDay = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("it-IT", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const maskIban = (iban: string) => `${iban.slice(0, 4)}…${iban.slice(-4)}`;
const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("it-IT", { day: "numeric", month: "short", timeZone: "UTC" });

/** Stipendio: i cedolini caricati in PDF, letti e ridotti ai numeri che contano. */
export default async function SalaryPage({ searchParams }: PageProps<"/stipendio">) {
  const sp = await searchParams;
  const error = typeof sp.error === "string" ? sp.error : null;
  const ok = typeof sp.ok === "string" ? sp.ok.split(",") : [];

  let slips: Payslip[] = [];
  let funds: PensionFund[] = [];
  let settings: PayslipSettings = { pensionFundId: null };
  let pdfs: Record<string, PayslipPdfMeta> = {};
  let loadError: string | null = null;
  try {
    [slips, funds, settings, pdfs] = await Promise.all([listPayslips(), listPensionFunds(), getPayslipSettings(), listPayslipPdfs()]);
  } catch (e) {
    loadError = e instanceof Error ? e.message : String(e);
  }
  // I movimenti salvati, per trovare quando e su che conto è arrivato ogni netto
  let moves: Movement[] = [];
  if (hasStore()) {
    try {
      if ((await listSessions()).length) moves = (await loadMovements(psuHeadersFrom(await headers()))).moves;
    } catch {
      // senza movimenti si mostra solo quello che dice il cedolino
    }
  }
  const groups = byEmployer(slips);
  // Senza cedolini: gli stipendi riconosciuti nei movimenti della banca (stesso pagatore, ogni mese)
  const today = todayRome();
  const bankPays = slips.length ? [] : moves.filter((m) => !m.info?.pending && isSalary(m, moves)).sort((a, b) => a.date.localeCompare(b.date));
  const bankByMonth = new Map<string, { date: string; amount: number }>();
  for (const m of bankPays) {
    const k = m.date.slice(0, 7);
    const was = bankByMonth.get(k);
    bankByMonth.set(k, { date: was?.date ?? m.date, amount: (was?.amount ?? 0) + m.amount });
  }
  const bankMonths = [...bankByMonth.values()];
  const bankLast = bankPays.at(-1) ?? null;
  const bankAvg = bankMonths.length ? bankMonths.slice(-12).reduce((t, x) => t + x.amount, 0) / Math.min(12, bankMonths.length) : 0;
  const coming = slips.length ? null : nextSalary(moves, today);
  // Il movimento più vecchio salvato: prima di quella data l'accredito non si può cercare
  const oldestMove = moves.reduce<string | null>((a, m) => (a === null || m.date < a ? m.date : a), null);
  // Riquadri, medie e andamento sugli stipendi del mese: tredicesima e quattordicesima si vedono nell'elenco
  const regular = regularSlips(slips);
  const last = regular.at(-1) ?? slips.at(-1);
  // Il mese prima, per la differenza nella carta in alto: solo fra stipendi del mese
  const prevRegular = regular.length >= 2 && last === regular.at(-1) ? regular.at(-2)! : null;
  const monthly = regular.length ? regular : slips;
  const recent = monthly.slice(-12);
  const avgNet = recent.length ? recent.reduce((s, p) => s + p.net, 0) / recent.length : 0;
  const linked = funds.find((f) => f.id === settings.pensionFundId) ?? null;
  // I cedolini di cui c'è il PDF, dal più vecchio: il visualizzatore li scorre con le frecce
  const docs: PayslipDoc[] = slips
    .filter((p) => pdfs[payslipId(p)])
    .map((p) => ({
      month: payslipId(p),
      label: labelOf(p),
      sub: `netto ${eur(p.net)}`,
      url: `/api/payslip/pdf/${payslipId(p)}?v=${encodeURIComponent(pdfs[payslipId(p)].uploadedAt)}`,
    }));
  const docOf = new Map(docs.map((d) => [d.month, d]));
  const lastDoc = docs.at(-1);
  const missingPdf = slips.length - docs.length;
  const meal = mealVoucherSummary(slips);
  const mealPrev = meal && meal.months.length >= 2 ? meal.months.at(-2)! : null;

  return (
    <main className="container">
      <Nav current="/stipendio" />
      <h1 className="page-title">Stipendio</h1>
      <p className="page-lead">
        Quanto ti arriva, quando arriva il prossimo e, con i cedolini in PDF, dove va il resto del lordo.
      </p>

      {error && <div className="notice error">{error}</div>}
      {loadError && <div className="notice error">{loadError}</div>}
      {ok.length > 0 && <div className="notice">Letti: {ok.map(slipLabel).join(", ")}.</div>}

      {last ? (
        <>
          <HeroCard
            label={`Netto di ${labelOf(last)}`}
            value={eur(last.net)}
            stamp={last.payDate ? `accreditato il ${day(last.payDate)}` : undefined}
            chips={
              <>
                {prevRegular && (
                  <span className="chip">
                    <Delta now={last.net} before={prevRegular.net} good="up" suffix={`su ${monthLabel(prevRegular.month).split(" ")[0]}`} />
                  </span>
                )}
                <span className="chip">
                  Lordo <span className="hero-alt-value">{eur(last.gross)}</span>
                </span>
                <span className="chip">
                  Media <span className="hero-alt-value">{eur(avgNet)}</span> {recent.length === 1 ? "su 1 mese" : `su ${recent.length} mesi`}
                </span>
                {last.mealVouchers ? (
                  <span className="chip">
                    Buoni pasto <span className="hero-alt-value">{eur(last.mealVouchers)}</span>
                  </span>
                ) : null}
              </>
            }
          />

          {lastDoc && (
            <div className="pv-open-row">
              <OpenPayslip month={lastDoc.month} url={lastDoc.url} className="btn pv-open">
                <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8zM14 3v5h5M9 13h6M9 17h4" />
                </svg>
                Apri il cedolino di {lastDoc.label}
              </OpenPayslip>
              {docs.length > 1 && (
                <span className="chart-note">
                  {docs.length === 2 ? "c’è anche il mese prima" : `e gli altri ${docs.length - 1} mesi`}: frecce ← → o scorri col dito
                </span>
              )}
            </div>
          )}

          <section className="card chart-card">
            <StackBar
              caption={<>Dove va il lordo di {labelOf(last)}: <span className="money">{eur(last.gross)}</span></>}
              rows={[
                { key: "net", label: "Netto in busta", value: last.net },
                { key: "irpef", label: "IRPEF", value: last.irpef ?? 0 },
                { key: "inps", label: "Contributi INPS", value: last.inps },
                { key: "add", label: "Addizionali regionale e comunale", value: last.surcharges },
                { key: "fund", label: "Fondo pensione (tua quota)", value: last.pensionEmployee },
                {
                  key: "other",
                  label: "Altre trattenute",
                  value: Math.max(0, Math.round((last.deductions - (last.irpef ?? 0) - last.inps - last.surcharges - last.pensionEmployee) * 100) / 100),
                },
              ]}
            />
          </section>

          {monthly.length >= 2 && (
            <section className="card chart-card">
              <div className="chart-title">Netto mese per mese</div>
              <TrendChart points={monthly.map((p) => ({ date: p.payDate ?? `${p.month}-27`, value: p.net }))} label="Netto" />
            </section>
          )}

          {meal && (
            <section className="card slip-card" aria-label="Buoni pasto">
              <SlipHead
                title="Buoni pasto"
                sub={[`nel ${meal.year}`, meal.yearCount !== null ? `${meal.yearCount} buoni` : null].filter(Boolean).join(" · ")}
                total={eur(meal.yearTotal)}
                note={meal.prevYearTotal !== null ? `${eur(meal.prevYearTotal)} nel ${meal.prevYear}` : null}
              />
              <dl className="slip-stats">
                <div>
                  <dt>{monthLabel(meal.latest.month).split(" ")[0]}</dt>
                  <dd>{eur(meal.latest.total)}</dd>
                  <span>
                    {meal.latest.total <= 0
                      ? "nessun buono nel mese"
                      : meal.latest.count
                        ? `${meal.latest.count} × ${meal.latest.value ? eur(meal.latest.value) : "buono"}`
                        : mealPrev
                          ? mealPrev.total === meal.latest.total
                            ? `come ${monthLabel(mealPrev.month).split(" ")[0]}`
                            : `${meal.latest.total > mealPrev.total ? "+" : "−"}${eur(Math.abs(meal.latest.total - mealPrev.total))} su ${monthLabel(mealPrev.month).split(" ")[0]}`
                          : "nel mese"}
                  </span>
                </div>
                <div>
                  <dt>Media al mese</dt>
                  <dd>{eur(meal.avgMonth)}</dd>
                  <span>
                    {meal.avgCount !== null ? `${num(meal.avgCount)} buoni, ` : ""}
                    {Math.min(12, meal.months.length) === 1 ? "su 1 mese" : `su ${Math.min(12, meal.months.length)} mesi`}
                  </span>
                </div>
                {last.mealVouchers ? (
                  <div>
                    <dt>Netto più buoni</dt>
                    <dd>{eur(last.net + last.mealVouchers)}</dd>
                    <span>quello che ti arriva davvero a {monthLabel(last.month).split(" ")[0]}</span>
                  </div>
                ) : null}
                {/* Se i mesi sono tutti di quest'anno "In tutto" ripeterebbe il totale in testa */}
                {meal.allTotal !== meal.yearTotal && (
                  <div>
                    <dt>In tutto</dt>
                    <dd>{eur(meal.allTotal)}</dd>
                    <span>da {monthLabel(meal.months[0].month)}</span>
                  </div>
                )}
              </dl>
              {meal.months.length >= 2 && <MealChart months={meal.months.slice(-12)} />}
            </section>
          )}

          <div className="slip-duo">
            {(last.pensionDeductible !== null || last.tfrToFund) && (
              <section className="card slip-card" aria-label="Fondo pensione">
                <SlipHead title="Fondo pensione" sub={`${last.pensionFund ? prettyFund(last.pensionFund) : "dal cedolino"} · ${monthLabel(last.month)}`} total={eur(pensionInflow(last))} note="versato nel mese" />
                <SplitBar
                  label={`Cosa entra nel fondo a ${monthLabel(last.month)}`}
                  parts={[
                    { key: "you", label: "Tua quota", value: last.pensionEmployee },
                    { key: "firm", label: "Quota dell’azienda", value: employerPension(last) ?? 0, hint: `deducibili ${eur(last.pensionDeductible ?? 0)} meno la tua quota` },
                    ...(last.tfrToFund ? [{ key: "tfr", label: "TFR", value: last.tfrMonth ?? 0 }] : []),
                  ]}
                />
                <form className="slip-link" method="post" action="/api/payslip">
                  <input type="hidden" name="action" value="link" />
                  <label htmlFor="slip-fund">Aggiorna da solo il versamento mensile di</label>
                  <div className="slip-link-row">
                    <select id="slip-fund" name="pensionFundId" defaultValue={settings.pensionFundId ?? ""}>
                      <option value="">nessun fondo</option>
                      {funds.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                    </select>
                    <button className="btn" type="submit">Salva</button>
                  </div>
                  {linked && <p className="form-hint">A ogni cedolino nuovo, {linked.name} prende come versamento mensile quello del mese.</p>}
                </form>
              </section>
            )}

            <section className="card slip-card" aria-label="TFR">
              <SlipHead title="TFR" sub={`maturato fino a ${monthLabel(last.month)}`} total={eur((last.tfrPriorYears ?? 0) + (last.tfrYear ?? 0))} note={last.tfrMonth ? `+${eur(last.tfrMonth)} questo mese` : null} />
              <SplitBar
                label="Da quando si è formato"
                parts={[
                  { key: "past", label: "Fino al 31/12 dell’anno scorso", value: last.tfrPriorYears ?? 0 },
                  {
                    key: "year",
                    label: "Quest’anno",
                    value: last.tfrYear ?? 0,
                    hint: last.tfrFundYear ? `di cui ${eur(last.tfrFundYear)} al fondo pensione` : null,
                  },
                ]}
              />
              <p className="slip-foot">
                {last.tfrToFund
                  ? `Il TFR di ogni mese va al fondo pensione${last.pensionFund ? ` ${prettyFund(last.pensionFund)}` : ""}.`
                  : "Il TFR resta in azienda e si rivaluta ogni anno: lo ricevi quando il rapporto di lavoro finisce."}
              </p>
            </section>

            {(last.leaveHours !== null || last.rolHours !== null) && (
              <section className="card slip-card" aria-label="Ferie e permessi">
                <SlipHead title="Ferie e permessi" sub={`residui a fine ${monthLabel(last.month)}`} total={`${num(((last.leaveHours ?? 0) + (last.rolHours ?? 0)) / 8)} gg`} note="giornate da 8 ore" />
                <dl className="slip-rows">
                  {last.leaveHours !== null && (
                    <div><dt>Ferie</dt><dd>{num(last.leaveHours / 8)} gg <span>{num(last.leaveHours)} ore</span></dd></div>
                  )}
                  {last.rolHours !== null && (
                    <div><dt>Permessi (ROL)</dt><dd>{num(last.rolHours / 8)} gg <span>{num(last.rolHours)} ore</span></dd></div>
                  )}
                </dl>
              </section>
            )}
          </div>

          <h2 className="section-head">Cedolini</h2>
          {missingPdf > 0 && (
            <p className="chart-note">
              {missingPdf === 1 ? "Di un cedolino" : `Di ${missingPdf} cedolini`} ci sono solo i numeri: sono stati caricati quando Saldi
              non teneva il PDF. Ricaricali qui sotto per poterli riaprire.
            </p>
          )}
          {groups.map((g) => (
            <section key={g.last} className="card bank">
              <div className="bank-head">
                <div>
                  <div className="bank-name">{g.employer ? prettyName(g.employer) : "Azienda non indicata"}</div>
                  <div className="bank-meta">
                    {g.city && `${prettyName(g.city)} · `}
                    {g.first === g.last ? monthLabel(g.first) : `da ${monthLabel(g.first)} a ${monthLabel(g.last)}`}
                    {g.hiredAt && ` · assunto il ${fullDay(g.hiredAt)}`}
                  </div>
                </div>
                <div className="bank-sum">
                  {eur(g.net)}
                  <div className="gain gain-pct">{g.slips.length === 1 ? "1 cedolino" : `${g.slips.length} cedolini`}</div>
                </div>
              </div>
              {g.slips.map((p) => {
                const credit = findCredit(p, moves);
                const when = credit?.date ?? p.payDate;
                const where = credit?.account ?? (p.bank ? `${prettyName(p.bank)}${p.iban ? `, IBAN ${maskIban(p.iban)}` : ""}` : p.iban ? `IBAN ${maskIban(p.iban)}` : null);
                return (
                  <RowFold
                    key={payslipId(p)}
                    head={
                      <>
                        <span className="row-main">
                          <span className="row-title">{p.extra ? `${monthLabel(p.month)} · ${p.extra}` : monthLabel(p.month)}</span>
                          <span className="row-sub">{when ? `arrivato il ${day(when)}` : `lordo ${eur(p.gross)}`}</span>
                        </span>
                        <span className="row-end">
                          <span className="amount">{eur(p.net)}</span>
                        </span>
                      </>
                    }
                  >
                    <div>
                      Lordo <strong>{eur(p.gross)}</strong>{grossLooksDoubled(p) && " (sembra contato due volte: ricarica il PDF)"} · IRPEF <strong>{eur(p.irpef ?? 0)}</strong> · INPS <strong>{eur(p.inps)}</strong>
                      {p.mealVouchers ? <> · buoni pasto <strong>{eur(p.mealVouchers)}</strong></> : null}
                    </div>
                    {(when || where) && (
                      <div>
                        {when ? `Arrivato il ${fullDay(when)}` : "Arrivato"}
                        {where && ` su ${where}`}
                        {!credit && oldestMove !== null && oldestMove <= `${p.month}-01` && " (movimento non trovato nei conti)"}
                      </div>
                    )}
                    <div className="row-actions">
                      {docOf.has(payslipId(p)) && (
                        <OpenPayslip month={payslipId(p)} url={docOf.get(payslipId(p))!.url} label={`Vedi il cedolino di ${labelOf(p)}`}>
                          Vedi il PDF
                        </OpenPayslip>
                      )}
                      <form method="post" action="/api/payslip">
                        <input type="hidden" name="action" value="delete" />
                        <input type="hidden" name="month" value={payslipId(p)} />
                        <button className="btn btn-ghost danger" type="submit">Elimina</button>
                      </form>
                    </div>
                  </RowFold>
                );
              })}
            </section>
          ))}
        </>
      ) : (
        !loadError && (
          <>
            {bankLast ? (
              <>
                <HeroCard
                  label="Ultimo stipendio arrivato"
                  value={eur(bankLast.amount)}
                  stamp={`il ${day(bankLast.date)}`}
                  chips={
                    <>
                      {coming && (
                        <span className="chip">
                          prossimo {coming.days > 0 ? <>il {day(coming.date)}, tra {coming.days} {coming.days === 1 ? "giorno" : "giorni"}</> : coming.days === 0 ? "oggi" : "in ritardo"}
                        </span>
                      )}
                      {bankMonths.length > 1 && (
                        <span className="chip">
                          Media <span className="hero-alt-value">{eur(bankAvg)}</span> su {Math.min(12, bankMonths.length)} mesi
                        </span>
                      )}
                      <span className="chip">da {displayParty(bankLast.party)}</span>
                    </>
                  }
                />
                {bankMonths.length >= 2 && (
                  <section className="card chart-card">
                    <div className="chart-title">Arrivato mese per mese</div>
                    <p className="chart-note">Dai movimenti della banca: i mesi con tredicesima o premi spiccano.</p>
                    <TrendChart points={bankMonths.map((x) => ({ date: x.date, value: x.amount }))} label="Stipendio" />
                  </section>
                )}
              </>
            ) : (
              <div className="card empty">
                <p>Nessuno stipendio riconosciuto nei movimenti e nessun cedolino caricato.</p>
              </div>
            )}
            <section className="card slip-pitch" aria-labelledby="pitch-title">
              <div className="form-title" id="pitch-title">Con i cedolini vedi anche</div>
              <ul className="pitch-list">
                <li><Icon name="chart" size={18} /> dove va il lordo: tasse, contributi, addizionali</li>
                <li><Icon name="umbrella" size={18} /> TFR maturato e fondo pensione</li>
                <li><Icon name="calendar" size={18} /> ferie e permessi che ti restano</li>
                <li><Icon name="ticket" size={18} /> i buoni pasto, mese per mese</li>
                <li><Icon name="receipt" size={18} /> il PDF, da riaprire al volo</li>
              </ul>
            </section>
          </>
        )
      )}

      {slips.length > 0 ? (
        <AddFold title="Carica altri cedolini" open={false}>
          <form className="form-grid" method="post" action="/api/payslip" encType="multipart/form-data">
        <input type="hidden" name="action" value="import" />
        <label className="dropzone">
          <Icon name="report" size={28} />
          <span className="dz-empty">
            <strong>Trascina qui i PDF</strong> o tocca per sceglierli
          </span>
          <span className="dz-ready">PDF scelti: premi Carica</span>
          <span className="chart-note" style={{ margin: 0 }}>anche più di uno insieme</span>
          <input type="file" name="files" accept="application/pdf,.pdf" multiple required aria-label="PDF dei cedolini (anche più di uno)" />
        </label>
        <p className="chart-note" style={{ margin: 0 }}>
          Lo stesso mese caricato due volte sostituisce il precedente. Funziona con i cedolini “Libro Unico del Lavoro” e Zucchetti
          generati dal software paghe; non con scansioni o foto. Vedi anche la <Link href="/pensione">Pensione</Link>.
        </p>
        <button className="btn btn-primary" type="submit">Carica</button>
          </form>
        </AddFold>
      ) : (
        <form className="card form-grid" method="post" action="/api/payslip" encType="multipart/form-data" style={{ marginTop: 16 }}>
          <div className="form-title">Carica i cedolini</div>
        <input type="hidden" name="action" value="import" />
        <label className="dropzone">
          <Icon name="report" size={28} />
          <span className="dz-empty">
            <strong>Trascina qui i PDF</strong> o tocca per sceglierli
          </span>
          <span className="dz-ready">PDF scelti: premi Carica</span>
          <span className="chart-note" style={{ margin: 0 }}>anche più di uno insieme</span>
          <input type="file" name="files" accept="application/pdf,.pdf" multiple required aria-label="PDF dei cedolini (anche più di uno)" />
        </label>
        <p className="chart-note" style={{ margin: 0 }}>
          Lo stesso mese caricato due volte sostituisce il precedente. Funziona con i cedolini “Libro Unico del Lavoro” e Zucchetti
          generati dal software paghe; non con scansioni o foto. Vedi anche la <Link href="/pensione">Pensione</Link>.
        </p>
        <button className="btn btn-primary" type="submit">Carica</button>
        </form>
      )}

      <PayslipViewer docs={docs} />
    </main>
  );
}

/** Testa dei blocchi del cedolino: titolo e sottotitolo a sinistra, la cifra a destra. */
function SlipHead({ title, sub, total, note }: { title: string; sub: string; total: string; note?: string | null }) {
  return (
    <header className="slip-head">
      <div>
        <h3 className="slip-title">{title}</h3>
        <p className="slip-sub">{sub}</p>
      </div>
      <div className="slip-fig">
        <strong className="slip-total">{total}</strong>
        {note && <span className="slip-note">{note}</span>}
      </div>
    </header>
  );
}

/** Una barra divisa nelle sue parti, con sotto le righe in legenda: colore, nome, importo. */
function SplitBar({ label, parts }: { label: string; parts: { key: string; label: string; value: number; hint?: string | null }[] }) {
  const total = parts.reduce((s, x) => s + Math.max(0, x.value), 0);
  return (
    <div className="slip-split">
      {total > 0 && (
        <div className="slip-bar" role="img" aria-label={label}>
          {parts.map((x, i) => x.value > 0 && <span key={x.key} className={`slip-seg s${i + 1}`} style={{ flexGrow: x.value }} />)}
        </div>
      )}
      <dl className="slip-rows">
        {parts.map((x, i) => (
          <div key={x.key}>
            <dt>
              <i className={`slip-dot s${i + 1}`} aria-hidden />
              {x.label}
              {x.hint && <small>{x.hint}</small>}
            </dt>
            <dd>{eur(x.value)}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** "AMUNDI SECONDA PENSIONE" → "Amundi Seconda Pensione". */
function prettyFund(name: string): string {
  return name === name.toUpperCase() ? name.toLowerCase().replace(/(^|\s)(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase()) : name;
}
