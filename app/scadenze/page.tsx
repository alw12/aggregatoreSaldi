import Link from "next/link";
import { AddFold } from "@/app/add-fold";
import { cookies, headers } from "next/headers";
import { CopyField } from "@/app/claude/copy-field";
import { AUTH_COOKIE, authRole } from "@/lib/auth";
import { getFeed, type CalendarFeed } from "@/lib/ics-store";
import { Nav } from "@/app/nav";
import { psuHeadersFrom } from "@/lib/data";
import { hasStore } from "@/lib/store";
import { loadOverview } from "@/lib/overview";
import { todayRome } from "@/lib/history";
import { calendarFor, listDeadlines, type Deadline } from "@/lib/deadline-store";
import { daysUntil, DOCUMENT_REMIND_DAYS, DOCUMENTS, isSaving, MAX_REMIND_DAYS, repeatLabel, type DueItem } from "@/lib/deadlines";
import { fundOf } from "@/lib/year-store";
import type { YearFund } from "@/lib/year-plan";
import { telegramChat, telegramConfigured } from "@/lib/telegram";
import { CATEGORIES, categoryKeys } from "@/lib/categories";
import { listCustomCategories } from "@/lib/cat-store";
import { dueLabel } from "@/lib/screen-view";
import { IconBubble, type IconName, type Tone } from "@/app/icons";

export const dynamic = "force-dynamic";

const eur = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" }).format(n);
const it = (n: number | null) => (n !== null ? String(n).replace(".", ",") : undefined);
const dayLabel = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("it-IT", { weekday: "short", day: "numeric", timeZone: "UTC" });
const monthLabel = (ym: string) => new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("it-IT", { month: "long", year: "numeric", timeZone: "UTC" });
/** Icona e colore per chi ha generato la scadenza: le stesse in testa e nella linea del tempo. */
const SOURCE_ICON: Record<DueItem["source"], [IconName, Tone]> = {
  manuale: ["calendar", "s1"],
  carta: ["card", "neg"],
  debito: ["receipt", "warn"],
  ricorrente: ["repeat", "s2"],
  buono: ["coins", "s3"],
  rata: ["receipt", "warn"],
  risparmio: ["target", "s3"],
};
const SOURCE_LABEL: Record<DueItem["source"], string> = { manuale: "", carta: "carta", debito: "debito", ricorrente: "spesa fissa", buono: "buono postale", rata: "rata", risparmio: "non è una spesa" };
/** "≈ " davanti agli importi che cambiano ogni volta. */
const amountOf = (i: DueItem) => (i.amount === null ? "—" : `${i.estimated ? "≈ " : ""}${eur(i.amount)}`);
const kindOf = (i: DueItem) => (i.source === "manuale" ? repeatLabel(i.repeat, i.years) : `${SOURCE_LABEL[i.source]}${i.every || i.repeat === "yearly" ? ` · ${repeatLabel(i.repeat, i.years, i.every)}` : ""}${i.estimated ? " · stima" : ""}`);
const spent = (list: DueItem[]) => list.filter((i) => !isSaving(i)).reduce((s, i) => s + (i.amount ?? 0), 0);
const putAside = (list: DueItem[]) => list.filter(isSaving).reduce((s, i) => s + (i.amount ?? 0), 0);

/** Scadenze: bollo, assicurazione, revisione e tutto quello che Saldi sa già (carte, debiti, spese fisse, buoni). */
export default async function DeadlinesPage({ searchParams }: PageProps<"/scadenze">) {
  const sp = await searchParams;
  const error = typeof sp.error === "string" ? sp.error : null;
  const editId = typeof sp.edit === "string" ? sp.edit : null;
  const today = todayRome();

  let items: DueItem[] = [];
  let manual: Deadline[] = [];
  let fund: YearFund | null = null;
  let tg = false;
  let feed: CalendarFeed | null = null;
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
  let loadError: string | null = null;
  if (hasStore()) {
    try {
      const [o, list] = await Promise.all([loadOverview(psuHeadersFrom(h)), listDeadlines(), listCustomCategories().catch(() => null)]);
      manual = list;
      // Il bot di sola lettura non vede l'indirizzo: resterebbe valido anche dopo averlo disconnesso
      feed = await getFeed();
      if (feed && (await authRole((await cookies()).get(AUTH_COOKIE)?.value)) !== "owner") feed = null;
      items = calendarFor(o, manual, today);
      fund = fundOf(o, manual, today);
      tg = telegramConfigured() && !!(await telegramChat());
    } catch (e) {
      loadError = e instanceof Error ? e.message : String(e);
    }
  }
  const editing = editId ? manual.find((d) => d.id === editId) ?? null : null;
  const months = [...new Set(items.map((i) => i.date.slice(0, 7)))];
  const first = [...items].sort((a, b) => a.date.localeCompare(b.date))[0] ?? null;
  const soon = items.filter((i) => daysUntil(today, i.date) <= 30);
  const next30 = spent(soon);
  const aside30 = putAside(soon);

  return (
    <main className="container">
      <Nav current="/scadenze" />
      <h1 className="page-title">Scadenze</h1>
      <p className="page-lead">
        I prossimi 90 giorni: le scadenze che aggiungi tu (bollo, assicurazione, revisione, tasse) e quelle che Saldi conosce già, cioè addebiti delle
        carte, rate, affitto e altre spese fisse, piano di accumulo e buoni in scadenza. I soldi messi da parte non contano nei totali.
      </p>

      {error && <div className="notice error">{error}</div>}
      {loadError && <div className="notice error">{loadError}</div>}
      {!loadError && (
        <div className="notice">
          {tg
            ? "Per quelle che aggiungi tu arriva un promemoria su Telegram, i giorni prima che scegli."
            : <>I promemoria arrivano su Telegram: collegalo in <Link href="/avvisi">Avvisi</Link>.</>}
        </div>
      )}

      {first && (
        <section className="hero balance-card" aria-label="La prossima scadenza">
          <div className="hero-top">
            <span className="hero-label">La prossima</span>
            <span className="hero-stamp">{dayLabel(first.date)}</span>
          </div>
          <div className="due-next" style={{ margin: "14px 0 16px" }}>
            <IconBubble name={SOURCE_ICON[first.source][0]} tone={SOURCE_ICON[first.source][1]} />
            <div className="due-next-main">
              <div className="due-next-name">{first.name}</div>
              <div className="due-next-when">
                {dueLabel(today, first.date)} · {kindOf(first)}
              </div>
            </div>
            <div className="due-next-amt">{amountOf(first)}</div>
          </div>
          <div className="hero-chips">
            <span className="chip">
              Nei prossimi 30 giorni <span className="hero-alt-value">{eur(next30)}</span>
            </span>
            <span className="chip">
              In 90 giorni <span className="hero-alt-value">{eur(spent(items.filter((i) => daysUntil(today, i.date) <= 90)))}</span>
            </span>
            {aside30 > 0 && (
              <span className="chip">
                Messi da parte <span className="hero-alt-value">{eur(aside30)}</span>
              </span>
            )}
            <span className="chip">{soon.length} scadenze</span>
          </div>
        </section>
      )}

      {months.map((m) => (
        <section key={m} className="card bank">
          <div className="bank-head">
            <div className="bank-name" style={{ textTransform: "capitalize" }}>{monthLabel(m)}</div>
            <div className="bank-sum">{eur(spent(items.filter((i) => i.date.startsWith(m))))}</div>
          </div>
          <div className="timeline">
            {items.filter((i) => i.date.startsWith(m)).map((i) => (
              <div key={i.key} className="tl-item">
                <IconBubble name={SOURCE_ICON[i.source][0]} tone={SOURCE_ICON[i.source][1]} />
                <div className="row-main">
                  <div className="tl-day">{dayLabel(i.date)}</div>
                  <div className="row-title">
                    {i.source === "manuale" ? i.name : <Link href={i.href}>{i.name}</Link>}
                    {daysUntil(today, i.date) <= 7 && <span className="badge">{dueLabel(today, i.date)}</span>}
                  </div>
                  <div className="row-sub">
                    {kindOf(i)}
                    {daysUntil(today, i.date) > 7 && ` · ${dueLabel(today, i.date)}`}
                  </div>
                  {i.id && (
                    <div className="row-actions tl-actions">
                      <form method="post" action="/api/deadlines">
                        <input type="hidden" name="id" value={i.id} />
                        <button className="btn btn-ghost" type="submit" name="action" value="done">✓ {i.repeat === "none" ? "Fatto, togli" : "Fatto"}</button>
                      </form>
                      <Link className="btn btn-ghost" href={`/scadenze?edit=${i.id}#modulo`}>Modifica</Link>
                    </div>
                  )}
                </div>
                <div className="row-end">
                  <span className="amount">{amountOf(i)}</span>
                </div>
              </div>
            ))}
          </div>
        </section>
      ))}

      {!items.length && !loadError && <div className="card empty"><p>Niente in scadenza nei prossimi 90 giorni.</p></div>}

      {fund && !loadError && (
        <section id="fondo" className="card ledger fc-ledger" aria-label="Fondo per le spese annuali">
          <div className="chart-title">Fondo per le spese annuali</div>
          <p className="chart-note">
            {fund.items.length
              ? <>Metti da parte <strong className="money">{eur(fund.monthly)}</strong> al mese dopo lo stipendio e queste spese non pesano sul mese in cui arrivano. Oggi dovresti averci già <strong className="money">{eur(fund.ready)}</strong>.</>
              : "Aggiungi qui sotto le spese che tornano ogni anno, con l’importo: bollo, assicurazione, revisione, regali di Natale. Ti dico quanto mettere da parte ogni mese."}
          </p>
          {fund.items.length > 0 && (
            <div className="alloc-legend">
              {fund.items.map((i) => (
                <div key={`${i.name}-${i.next}`} className="alloc-item">
                  <span className="ledger-sign" aria-hidden />
                  <span className="alloc-label">{i.name}<span className="fc-sub">{eur(i.amount)} {dueLabel(today, i.next)} · già pronti {eur(i.ready)}</span></span>
                  <span className="alloc-pct" />
                  <span className="alloc-value">{eur(i.monthly)}</span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {manual.length > 0 && (
        <>
          <h2 className="section-head">Le tue scadenze</h2>
          <section className="card bank">
            {manual.map((d) => (
              <div key={d.id} className="tl-item">
                <IconBubble name="calendar" tone="s1" />
                <div className="row-main">
                  <div className="row-title">
                    {d.name}
                    {d.category && d.amount ? <span className="badge">spesa programmata · {CATEGORIES[d.category]?.label ?? d.category}</span> : null}
                  </div>
                  <div className="account-iban">
                    {new Date(`${d.date}T00:00:00Z`).toLocaleDateString("it-IT", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })} · {repeatLabel(d.repeat, d.years)} · promemoria{" "}
                    {d.remindDays === 0 ? "il giorno stesso" : `${d.remindDays} giorni prima`}
                    {d.note && ` · ${d.note}`}
                  </div>
                  <div className="row-actions tl-actions">
                    <Link className="btn btn-ghost" href={`/scadenze?edit=${d.id}#modulo`}>Modifica</Link>
                    <form method="post" action="/api/deadlines">
                      <input type="hidden" name="action" value="delete" />
                      <input type="hidden" name="id" value={d.id} />
                      <button className="btn btn-ghost danger" type="submit">Elimina</button>
                    </form>
                  </div>
                </div>
                <div className="row-end">
                  <span className="amount">{d.amount !== null ? eur(d.amount) : "—"}</span>
                </div>
              </div>
            ))}
          </section>
        </>
      )}

      <AddFold title={editing ? `Modifica ${editing.name}` : "Aggiungi una scadenza"} open={!!editing || manual.length === 0}>
        <form key={editing?.id ?? "new"} className="form-grid" method="post" action="/api/deadlines">
          {editing && <input type="hidden" name="id" value={editing.id} />}
          <label>
            Cosa
            <input name="name" required maxLength={80} placeholder="es. Bollo auto, RC auto, patente" defaultValue={editing?.name} />
          </label>
          <label>
            Quando
            <input name="date" type="date" required defaultValue={editing?.date ?? today} />
          </label>
          <label>
            Importo in € (facoltativo)
            <input name="amount" inputMode="decimal" placeholder="es. 210" defaultValue={it(editing?.amount ?? null)} />
          </label>
          <label>
            Spesa programmata: categoria (facoltativo)
            <select name="category" defaultValue={editing?.category ?? ""}>
              <option value="">— solo promemoria —</option>
              {categoryKeys().map((k) => (
                <option key={k} value={k}>{CATEGORIES[k].label}</option>
              ))}
            </select>
          </label>
          <p className="form-hint">Con importo e categoria entra nella previsione di fine mese e nel budget di quella categoria, nel mese in cui cade.</p>
          <label>
            Si ripete
            <select name="repeat" defaultValue={editing?.repeat ?? "yearly"}>
              <option value="yearly">Ogni anno</option>
              <option value="monthly">Ogni mese</option>
              <option value="none">Una volta</option>
            </select>
          </label>
          <label>
            Ogni quanti anni (se si ripete ogni anno)
            <input name="years" type="number" min={1} max={20} defaultValue={editing?.years ?? 1} />
          </label>
          <label>
            Promemoria, giorni prima
            <input name="remindDays" type="number" min={0} max={MAX_REMIND_DAYS} defaultValue={editing?.remindDays ?? 7} />
          </label>
          <label>
            Nota (facoltativo)
            <input name="note" maxLength={200} placeholder="es. targa, compagnia" defaultValue={editing?.note ?? undefined} />
          </label>
          <button className="btn btn-primary" type="submit">Salva</button>
          {editing && <Link className="btn btn-ghost" href="/scadenze">Annulla</Link>}
        </form>
      </AddFold>

      <AddFold id="calendario" title="Nel calendario del telefono" open={sp.calendario === "1"}>
        {feed ? (
          <div className="form-grid">
            <p className="form-hint">
              Scadenze, rate e stipendio atteso dei prossimi mesi. Chi ha questo indirizzo li legge senza password: non darlo a nessuno, e se ti sfugge cambialo.
            </p>
            <CopyField label="Indirizzo" value={`https://${host}/api/calendar/${feed.token}.ics`} />
            <p className="form-hint">
              <strong>iPhone</strong>: <a href={`webcal://${host}/api/calendar/${feed.token}.ics`}>aggiungi al Calendario</a>. <strong>Google</strong>: da computer apri
              Google Calendar, “Altri calendari”, “Da URL”, e incolla l’indirizzo. Google lo rilegge anche solo una volta al giorno.
            </p>
            <form method="post" action="/api/calendar-feed" className="feed-acts">
              <label className="check"><input type="checkbox" name="amounts" defaultChecked={feed.amounts} /> Mostra anche importi e note</label>
              <button className="btn" type="submit" name="action" value="amounts">Salva</button>
            </form>
            <form method="post" action="/api/calendar-feed" className="feed-acts">
              <button className="btn btn-ghost" type="submit" name="action" value="renew">Cambia indirizzo</button>
              <button className="btn btn-ghost danger" type="submit" name="action" value="off">Spegni</button>
            </form>
          </div>
        ) : (
          <form className="form-grid" method="post" action="/api/calendar-feed">
            <p className="form-hint">Le scadenze, le rate e lo stipendio atteso in Google Calendar o nel Calendario di iPhone, sempre aggiornati. Creo un indirizzo segreto, che puoi cambiare o spegnere quando vuoi.</p>
            <label className="check"><input type="checkbox" name="amounts" /> Mostra anche importi e note (li vedrà anche Google o Apple)</label>
            <button className="btn btn-primary" type="submit" name="action" value="on">Crea l’indirizzo</button>
          </form>
        )}
      </AddFold>

      {/* Stesso aspetto di AddFold, senza id: in pagina ce n'è già uno */}
      <details className="card add-fold">
        <summary>
          <span className="add-plus" aria-hidden />
          <span className="form-title">Documento</span>
        </summary>
        <div className="add-body">
          <p className="chart-note" style={{ marginTop: 0 }}>
            Carta d’identità, patente, passaporto, tessera sanitaria, revisione: scrivi quando scade e {DOCUMENT_REMIND_DAYS} giorni prima te lo ricordo su Telegram,
            il tempo di prendere un appuntamento. Quando l’hai rinnovato premi “Fatto”: passa alla scadenza successiva.
          </p>
          <form className="form-grid" method="post" action="/api/deadlines">
            <label>
              Documento
              <select name="doc" defaultValue="ci">
                {DOCUMENTS.map((x) => (
                  <option key={x.key} value={x.key}>{x.name} (dura {x.years} anni)</option>
                ))}
              </select>
            </label>
            <label>
              Scade il
              <input name="date" type="date" required />
            </label>
            <label>
              Nota (facoltativo)
              <input name="note" maxLength={200} placeholder="es. di chi è, dove rinnovarlo" />
            </label>
            <button className="btn btn-primary" type="submit">Ricordamelo</button>
          </form>
        </div>
      </details>

      {/* Stesso aspetto di AddFold, senza id: in pagina ce n'è già uno */}
      <details className="card add-fold">
        <summary>
          <span className="add-plus" aria-hidden />
          <span className="form-title">Prova gratuita da disdire</span>
        </summary>
        <div className="add-body">
          <p className="chart-note" style={{ marginTop: 0 }}>
            Hai attivato un mese gratis? Scrivi quando si rinnova: 2 giorni prima ti ricordo su Telegram di disdirlo. Gli abbonamenti nuovi pagati con la carta hanno anche
            un pulsante sotto il messaggio della spesa.
          </p>
          <form className="form-grid" method="post" action="/api/deadlines">
            <input type="hidden" name="trial" value="1" />
            <input type="hidden" name="repeat" value="none" />
            <label>
              Servizio
              <input name="name" required maxLength={70} placeholder="es. Disney+" />
            </label>
            <label>
              Si rinnova il
              <input name="date" type="date" required />
            </label>
            <label>
              Quanto costerebbe in € (facoltativo)
              <input name="amount" inputMode="decimal" placeholder="es. 8,99" />
            </label>
            <button className="btn btn-primary" type="submit">Ricordamelo</button>
          </form>
        </div>
      </details>
    </main>
  );
}
