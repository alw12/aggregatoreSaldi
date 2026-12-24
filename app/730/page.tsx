import Link from "next/link";
import { AddFold } from "@/app/add-fold";
import { headers } from "next/headers";
import { Nav } from "@/app/nav";
import { psuHeadersFrom } from "@/lib/data";
import { hasStore, listSessions } from "@/lib/store";
import { loadMovements } from "@/lib/transactions";
import { deductionYears, listDeductions } from "@/lib/deductions-store";
import { cashProblem, FRANCHIGIA, VET_LIMIT, summarizeDeductions, type Deduction } from "@/lib/deductions";
import { listManualAccounts } from "@/lib/manual";
import { listReceipts } from "@/lib/receipt-store";
import { displayParty } from "@/lib/party";
import { todayRome } from "@/lib/history";
import { listPayslips } from "@/lib/payslip-store";
import { PENSION_CAP, pensionDeduction, type PensionDeduction } from "@/lib/pension-tax";

export const dynamic = "force-dynamic";

const eur = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" }).format(n);
const shortDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("it-IT", { day: "numeric", month: "short", timeZone: "UTC" });

/** Spese sanitarie e veterinarie dell'anno, per controllare il 730 precompilato. */
export default async function DeductionsPage({ searchParams }: PageProps<"/730">) {
  const sp = await searchParams;
  const error = typeof sp.error === "string" ? sp.error : null;
  const ok = sp.ok === "1";
  const today = todayRome();

  let items: Deduction[] = [];
  let years: string[] = [];
  let withPhoto = new Set<string>();
  let loadError: string | null = null;
  let fund: PensionDeduction | null = null;
  let accounts: { id: string; name: string }[] = [];
  let year = today.slice(0, 4);
  if (hasStore()) {
    try {
      // Leggere i movimenti salva le spese detraibili nuove (cache di 6 ore)
      if ((await listSessions()).length) await loadMovements(psuHeadersFrom(await headers())).catch(() => null);
      years = await deductionYears();
      year = typeof sp.anno === "string" && /^\d{4}$/.test(sp.anno) ? sp.anno : (years[0] ?? year);
      items = await listDeductions(year);
      accounts = (await listManualAccounts().catch(() => [])).filter((a) => a.currency === "EUR");
      withPhoto = new Set((await listReceipts().catch(() => [])).filter((r) => r.photo).map((r) => r.moveId));
      fund = pensionDeduction(await listPayslips(), year);
    } catch (e) {
      loadError = e instanceof Error ? e.message : String(e);
    }
  }
  const allYears = [...new Set([...years, today.slice(0, 4)])].sort().reverse();
  const s = summarizeDeductions(items);
  const first = items.filter((d) => d.source === "auto").map((d) => d.date).sort()[0];

  return (
    <main className="container">
      <Nav current="/730" />
      <h1 className="page-title">Spese per il 730</h1>
      <p className="page-lead">
        Farmacie, medici, dentisti, ottici, analisi e veterinari pagati dai conti collegati. Ti tornano il 19% di quello che supera {eur(FRANCHIGIA)} l’anno.
      </p>

      {loadError && <div className="notice error">{loadError}</div>}
      {error && <div className="notice error">{error}</div>}
      {ok && <div className="notice ok">Spesa aggiunta.</div>}

      {allYears.length > 1 && (
        <nav className="periods" aria-label="Anno">
          {allYears.map((y) => (
            <Link key={y} className="period" href={`/730?anno=${y}`} aria-current={y === year ? "page" : undefined}>
              {y}
            </Link>
          ))}
        </nav>
      )}

      <div className="tiles">
        <div className="tile">
          <span className="tile-label">Spese sanitarie {year}</span>
          <span className="tile-value">{eur(s.health)}</span>
          <span className="tile-sub">{s.health > FRANCHIGIA ? `${eur(s.health - FRANCHIGIA)} oltre la franchigia` : `sotto la franchigia di ${eur(FRANCHIGIA)}`}</span>
        </div>
        {s.vet > 0 && (
          <div className="tile">
            <span className="tile-label">Veterinarie</span>
            <span className="tile-value">{eur(s.vet)}</span>
            <span className="tile-sub">contano fino a {eur(VET_LIMIT)}</span>
          </div>
        )}
        <div className="tile">
          <span className="tile-label">Ti tornano circa</span>
          <span className="tile-value">{eur(s.back)}</span>
          <span className="tile-sub">19%, nel 730 dell’anno dopo</span>
        </div>
      </div>

      {fund && (
        <section className="card chart-card">
          <div className="chart-title">Fondo pensione {year}</div>
          <p className="chart-note">
            I contributi al fondo (tuoi e dell’azienda, non il TFR) si deducono fino a {eur(PENSION_CAP)} l’anno. Quelli trattenuti in busta sono già
            dedotti dall’azienda: nel 730 non devi fare niente, a meno di versamenti fatti per conto tuo fuori dalla busta paga.
          </p>
          <div className="tiles" style={{ marginBottom: 8 }}>
            <div className="tile">
              <span className="tile-label">Dedotti in busta</span>
              <span className="tile-value">{eur(fund.deducted)}</span>
              <span className="tile-sub">{fund.months === 1 ? "1 cedolino" : `${fund.months} cedolini`}, a fine anno circa {eur(fund.projected)}</span>
            </div>
            <div className="tile">
              <span className="tile-label">IRPEF risparmiata</span>
              <span className="tile-value">{eur(fund.saved)}</span>
              <span className="tile-sub">al {Math.round(fund.rate * 100)}%, a fine anno circa {eur(fund.savedProjected)}</span>
            </div>
            <div className="tile">
              <span className="tile-label">Spazio sotto il tetto</span>
              <span className="tile-value">{eur(fund.room)}</span>
              <span className="tile-sub">a fine anno, su {eur(PENSION_CAP)}</span>
            </div>
          </div>
          <p className="chart-note" style={{ marginBottom: 0 }}>
            Con un imponibile stimato di {eur(fund.taxableYear)} l’anno l’aliquota IRPEF più alta che paghi è il {Math.round(fund.rate * 100)}%: ogni 100 €
            in più versati al fondo entro il tetto costano {eur(100 - fund.rate * 100)} di stipendio netto, più le addizionali risparmiate. Dati
            dai cedolini in <Link href="/stipendio">Stipendio</Link>.
          </p>
        </section>
      )}

      <section className="card chart-card">
        <div className="chart-title">Spese trovate</div>
        <p className="chart-note">
          {first ? `Salvate dal ${shortDate(first)}: ` : ""}la banca dà solo gli ultimi mesi, quindi le tengo da parte man mano. Togli quelle che non sono spese
          sanitarie (es. in farmacia anche cosmetici) e aggiungi quelle pagate in contanti.
        </p>
        {items.length === 0 ? (
          <p className="chart-note" style={{ marginBottom: 0 }}>Nessuna spesa sanitaria nel {year}, per ora.</p>
        ) : (
          <div className="tx-list">
            {items.map((d) => (
              <div key={d.id} className={`ded${d.excluded ? " off" : ""}`}>
                <span className="ded-date">{shortDate(d.date)}</span>
                <span className="ded-main">
                  <span className="tx-party">{displayParty(d.party)}</span>
                  <span className="rec-meta">
                    {d.type === "veterinaria" ? "Veterinaria" : "Sanitaria"}
                    {d.source === "manuale" ? " · aggiunta a mano" : ""}
                    {d.excluded ? " · esclusa" : ""}
                    {cashProblem(d) && " · pagata in contanti: di norma non si detrae, non è nel totale"}
                    {withPhoto.has(d.id) && <> · <Link href={`/scontrini?m=${encodeURIComponent(d.id)}`}>scontrino</Link></>}
                  </span>
                </span>
                <span className="ded-amt">{eur(d.amount)}</span>
                <form method="post" action="/api/730">
                  <input type="hidden" name="year" value={year} />
                  <input type="hidden" name="id" value={d.id} />
                  <input type="hidden" name="action" value={d.source === "manuale" ? "delete" : "toggle"} />
                  <button className="btn btn-ghost" type="submit">{d.source === "manuale" ? "Elimina" : d.excluded ? "Includi" : "Escludi"}</button>
                </form>
              </div>
            ))}
          </div>
        )}
      </section>

      <AddFold title={"Aggiungi una spesa"} open={items.length === 0}>
        <form className="form-grid" method="post" action="/api/730">
          <p className="form-hint">Per quelle pagate in contanti o da un conto non collegato.</p>
          <input type="hidden" name="action" value="add" />
          <input type="hidden" name="year" value={year} />
          <label>
            Data
            <input name="date" type="date" required defaultValue={today} />
          </label>
          <label>
            A chi (farmacia, medico…)
            <input name="party" required maxLength={80} placeholder="es. Dentista Rossi" />
          </label>
          <label>
            Importo in €
            <input name="amount" required inputMode="decimal" placeholder="es. 80" />
          </label>
          <label>
            Tipo
            <select name="type" defaultValue="sanitaria">
              <option value="sanitaria">Sanitaria</option>
              <option value="veterinaria">Veterinaria</option>
            </select>
          </label>
          <label>
            Pagata con
            <select name="paid" defaultValue="tracciabile">
              <option value="tracciabile">Carta, bonifico o altro tracciabile</option>
              <option value="contanti">Contanti</option>
            </select>
          </label>
          <p className="form-hint">Medici, dentisti e veterinari si detraggono solo se pagati in modo tracciabile; per farmaci e strutture pubbliche vanno bene anche i contanti.</p>
          <label className="check"><input type="checkbox" name="move" value="1" /> Aggiungila anche ai movimenti, così conta nel budget</label>
          {accounts.length > 0 && (
            <label>
              Dal conto (se la aggiungi ai movimenti)
              <select name="account" defaultValue="">
                <option value="">— nessun conto —</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>{a.name}</option>
                ))}
              </select>
            </label>
          )}
          <p className="form-hint">Non spuntarla per le spese pagate da un conto collegato: la banca le porta già, conterebbero due volte.</p>
          <button className="btn btn-primary" type="submit">Aggiungi</button>
        </form>
      </AddFold>

      <p className="fineprint">
        Stima indicativa, non è una consulenza fiscale. Molte di queste spese sono già nel 730 precompilato (Sistema Tessera Sanitaria): usa l’elenco per
        controllare che ci siano tutte. Servono lo scontrino o la fattura con il tuo codice fiscale; medici e dentisti vanno pagati con carta o bonifico.
      </p>
    </main>
  );
}
