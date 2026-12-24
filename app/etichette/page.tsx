import Link from "next/link";
import { Icon } from "@/app/icons";
import { headers } from "next/headers";
import { Nav } from "@/app/nav";
import { HoldingBars } from "@/app/charts";
import { AddFold } from "@/app/add-fold";
import { psuHeadersFrom } from "@/lib/data";
import { hasStore, listSessions } from "@/lib/store";
import { loadMovements } from "@/lib/transactions";
import { listDebts } from "@/lib/debts";
import { loadCatOpts } from "@/lib/cat-store";
import { listOneOffTags, listTagCategories, loadTagStore } from "@/lib/tag-store";
import { CATEGORIES, categoryKeys } from "@/lib/categories";
import { resolveTags, sameTag, tagSummaries, type TagSummary } from "@/lib/tags";
import { isOneOffTag, ONE_OFF_TAG, STORNO_DAYS, STORNO_TAG } from "@/lib/analysis";
import { displayParty } from "@/lib/party";
import type { Movement } from "@/lib/flows";
import { getTrip } from "@/lib/trip-store";
import { tripSummary, type Trip, type TripSummary } from "@/lib/trip";
import { todayRome } from "@/lib/history";

export const dynamic = "force-dynamic";

const eur = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" }).format(n);
const eur0 = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: "always" }).format(n);
const day = (iso: string, year = false) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("it-IT", { day: "numeric", month: "short", ...(year ? { year: "numeric" } : {}), timeZone: "UTC" });
const span = (t: TagSummary) => (t.from === t.to ? day(t.from, true) : `dal ${day(t.from, t.from.slice(0, 4) !== t.to.slice(0, 4))} al ${day(t.to, true)}`);
const days = (t: TagSummary) => Math.round((Date.parse(`${t.to}T00:00:00Z`) - Date.parse(`${t.from}T00:00:00Z`)) / 86_400_000) + 1;
const moveLink = (t: string, m: Movement) => `/movimenti?etichetta=${encodeURIComponent(t)}&aperto=${encodeURIComponent(m.id)}#mv-${m.id.replace(/[^\w-]/g, "_")}`;

/**
 * Gruppi di movimenti con un'etichetta ("Lisbona 2026", "Lavori casa"): quanto è costato un viaggio o un
 * progetto, anche con le spese sparse in mesi e categorie diverse. Le etichette si danno da Movimenti.
 */
export default async function TagsPage({ searchParams }: PageProps<"/etichette">) {
  const sp = await searchParams;
  const str = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string).trim() : "");
  let list: TagSummary[] = [];
  let oneOff: string[] = [];
  let tagCats: Record<string, string> = {};
  let trip: Trip | null = null;
  let tripSum: TripSummary | null = null;
  const today = todayRome();
  let hasBanks = false;
  let error: string | null = str("error") || null;
  if (hasStore()) {
    try {
      hasBanks = (await listSessions()).length > 0;
      if (hasBanks) {
        const [data, store, cat] = await Promise.all([
          loadMovements(psuHeadersFrom(await headers())),
          loadTagStore(),
          listDebts().catch(() => []).then(loadCatOpts),
        ]);
        list = tagSummaries(data.moves, resolveTags(data.moves, store), cat);
        oneOff = await listOneOffTags().catch(() => []);
        tagCats = await listTagCategories();
        trip = await getTrip();
        if (trip) tripSum = tripSummary(data.moves, trip, today);
      }
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
  }
  const sel = str("t") ? (list.find((t) => sameTag(t.name, str("t"))) ?? null) : null;

  return (
    <main className="container">
      <Nav current="/etichette" />
      <h1 className="page-title">Etichette</h1>
      <p className="page-lead">
        Un viaggio, dei lavori in casa, un regalo di gruppo: dai la stessa etichetta ai movimenti e qui vedi quanto è costato in tutto, anche con le spese sparse in mesi e
        categorie diverse. Le etichette si danno da <Link href="/movimenti">Movimenti</Link>, toccando un movimento. Le etichette <strong>una tantum</strong> (regali,
        viaggi, elettronica; “{ONE_OFF_TAG}” lo è sempre) tengono quelle spese fuori da medie, spesa abituale e avvisi del budget: contano nei totali e nei report compaiono a parte. Con l’etichetta <strong>“{STORNO_TAG}”</strong> un movimento non conta per niente, e con lui il rientro
        che lo annulla (stesso conto, stesso importo, entro {STORNO_DAYS} giorni): un bonifico sbagliato e poi restituito, un addebito stornato.
      </p>

      {error && <div className="notice error">{error}</div>}
      {str("ok") === "deleted" && <div className="notice">Etichetta tolta da tutti i movimenti.</div>}
      {str("t") && !sel && !error && <div className="notice">Nessun movimento con l’etichetta “{str("t")}”.</div>}

      {hasBanks && (
        <section className={`card trip${trip && !trip.until ? " trip-on" : ""}`}>
          {trip && !trip.until ? (
            <>
              <div className="trip-head">
                <span className="trip-title"><span className="inline-icon"><Icon name="suitcase" size={16} /></span>In viaggio: {trip.name}</span>
                <form method="post" action="/api/trip">
                  <input type="hidden" name="action" value="end" />
                  <button className="btn" type="submit">Fine viaggio</button>
                </form>
              </div>
              {tripSum && (
                <p className="chart-note" style={{ margin: 0 }}>
                  Giorno {tripSum.days}: {eur0(tripSum.total)} in tutto, {eur0(tripSum.perDay)} al giorno. Ogni spesa da {day(trip.since, true)} prende l’etichetta, e la
                  sera ti mando il conto su Telegram.
                </p>
              )}
            </>
          ) : (
            <>
              <div className="trip-title"><span className="inline-icon"><Icon name="suitcase" size={16} /></span>Modalità viaggio</div>
              <p className="chart-note" style={{ margin: "4px 0 8px" }}>
                Da oggi a quando lo chiudi, ogni spesa prende l’etichetta del viaggio e la sera arriva il conto su Telegram. Anche con <code>/viaggio Lisbona 2026</code>{" "}
                sul bot.
              </p>
              <form className="tag-add" method="post" action="/api/trip">
                <input type="hidden" name="action" value="start" />
                <input name="name" placeholder="es. Lisbona 2026" aria-label="Nome del viaggio" maxLength={40} required />
                <button className="btn btn-primary" type="submit">Parto</button>
              </form>
            </>
          )}
        </section>
      )}

      {!hasBanks && !error && (
        <div className="card empty">
          <p>Le etichette si danno ai movimenti delle banche collegate.</p>
          <Link className="btn btn-primary" href="/connect">Collega una banca</Link>
        </div>
      )}

      {hasBanks && list.length === 0 && !error && (
        <div className="card empty">
          <p>
            Nessuna etichetta ancora. Apri <Link href="/movimenti">Movimenti</Link>, tocca una spesa e scrivi un nome in <strong>Etichette</strong> (es. “Lisbona 2026”): poi dalla
            stessa etichetta alle altre spese del viaggio.
          </p>
          <Link className="btn btn-primary" href="/movimenti">Vai ai movimenti</Link>
        </div>
      )}

      {sel && (
        <>
          <h2 className="report-month"><span className="inline-icon"><Icon name="tag" size={16} /></span>{sel.name}</h2>
          <form method="post" action="/api/tags" className="row-actions" style={{ justifyContent: "flex-start" }}>
            <input type="hidden" name="action" value="oneoff" />
            <input type="hidden" name="tag" value={sel.name} />
            {isOneOffTag(sel.name, oneOff) ? (
              <>
                <span className="tx-tag">una tantum</span>
                {!isOneOffTag(sel.name, []) && (
                  <button className="btn btn-ghost" type="submit" name="on" value="0">
                    Non è una tantum
                  </button>
                )}
              </>
            ) : (
              <button className="btn btn-ghost" type="submit" name="on" value="1" title="Regali, viaggi, elettronica: contano nei totali, non nelle medie né negli avvisi del budget">
                Segna come una tantum
              </button>
            )}
          </form>
          <p className="chart-note">
            {sel.count} {sel.count === 1 ? "movimento" : "movimenti"}, {span(sel)}
            {days(sel) > 1 && ` (${days(sel)} giorni)`}.
          </p>
          <div className="tiles">
            <div className="tile">
              <span className="tile-label">Speso</span>
              <span className="tile-value">{eur0(sel.spent)}</span>
              <span className="tile-sub">{days(sel) > 1 && sel.spent > 0 ? `${eur0(sel.spent / days(sel))} al giorno` : "uscite con questa etichetta"}</span>
            </div>
            {sel.received > 0 && (
              <div className="tile">
                <span className="tile-label">Ricevuto</span>
                <span className="tile-value up">{eur0(sel.received)}</span>
                <span className="tile-sub">rimborsi e quote</span>
              </div>
            )}
            {sel.received > 0 && (
              <div className="tile">
                <span className="tile-label">Costo netto</span>
                <span className={`tile-value${sel.net < 0 ? " up" : ""}`}>{eur0(sel.net)}</span>
                <span className="tile-sub">speso meno ricevuto</span>
              </div>
            )}
          </div>

          {sel.categories.length > 1 && (
            <section className="card chart-card">
              <HoldingBars caption="Per categoria" rows={sel.categories.map((c) => ({ key: c.key, label: c.label, value: c.total }))} slot={2} />
            </section>
          )}

          <section className="card chart-card">
            <div className="chart-title">Movimenti</div>
            <div className="tx-list">
              {sel.moves.map((m) => (
                <Link key={m.id} className="tx tx-link" href={moveLink(sel.name, m)}>
                  <span className="tx-party">{displayParty(m.party)}</span>
                  <span className="tx-meta">
                    {day(m.date, true)}, {m.account}
                  </span>
                  <span className={`tx-amount${m.amount > 0 ? " in" : ""}`}>
                    {m.amount > 0 ? "+" : ""}
                    {eur(m.amount)}
                  </span>
                </Link>
              ))}
            </div>
            <p className="chart-note" style={{ margin: "12px 0 0" }}>
              <Link href={`/movimenti?etichetta=${encodeURIComponent(sel.name)}`}>Apri in Movimenti</Link> per togliere o aggiungere l’etichetta.
            </p>
          </section>

          <AddFold title="Categoria dell’etichetta" open={!!tagCats[sel.name.toLocaleLowerCase("it")]}>
            <form className="form-grid" method="post" action="/api/tags">
              <input type="hidden" name="action" value="category" />
              <input type="hidden" name="tag" value={sel.name} />
              <label>
                Le spese con questa etichetta vanno in
                <select name="category" defaultValue={tagCats[sel.name.toLocaleLowerCase("it")] ?? ""}>
                  <option value="">— decide il negozio —</option>
                  {categoryKeys().map((k) => (
                    <option key={k} value={k}>{CATEGORIES[k].label}</option>
                  ))}
                </select>
              </label>
              <p className="form-hint">Vale in budget, report e medie. Le etichette con la parola “auto” entrano anche nel costo dell’auto.</p>
              <button className="btn btn-primary" type="submit">Salva</button>
            </form>
          </AddFold>

          <AddFold title="Rinomina o elimina l’etichetta" open={false}>
            <form className="form-grid" method="post" action="/api/tags">
              <input type="hidden" name="action" value="rename" />
              <input type="hidden" name="tag" value={sel.name} />
              <label>
                Nuovo nome
                <input name="to" defaultValue={sel.name} maxLength={40} required />
              </label>
              <button className="btn btn-primary" type="submit">Rinomina</button>
            </form>
            <form method="post" action="/api/tags" style={{ marginTop: 12 }}>
              <input type="hidden" name="action" value="delete" />
              <input type="hidden" name="tag" value={sel.name} />
              <button className="btn btn-ghost" type="submit">
                Togli l’etichetta da {sel.count === 1 ? "questo movimento" : `tutti i ${sel.count} movimenti`}
              </button>
            </form>
          </AddFold>
        </>
      )}

      {list.some((t) => t !== sel) && (
        <>
          <h2 className="section-head">{sel ? "Le altre etichette" : "Le tue etichette"}</h2>
          <section className="card tx-card">
            <div className="tx-list">
              {list
                .filter((t) => t !== sel)
                .map((t) => (
                  <Link key={t.name} className="tx tx-link" href={`/etichette?t=${encodeURIComponent(t.name)}`}>
                    <span className="tx-party"><span className="inline-icon"><Icon name="tag" size={14} /></span>{t.name}</span>
                    <span className="tx-meta">
                      {t.count} {t.count === 1 ? "movimento" : "movimenti"}, {span(t)}
                    </span>
                    <span className="tx-amount">{eur0(-t.net)}</span>
                  </Link>
                ))}
            </div>
          </section>
          <p className="chart-note">Il totale è il costo netto: le spese meno i rimborsi con la stessa etichetta. Contano i movimenti degli ultimi 13 mesi.</p>
        </>
      )}
    </main>
  );
}
