import type { ReactNode } from "react";
import Link from "next/link";
import { headers } from "next/headers";
import { Nav } from "@/app/nav";
import { psuHeadersFrom } from "@/lib/data";
import { hasStore, listSessions } from "@/lib/store";
import { loadMovements } from "@/lib/transactions";
import { analysisMoves } from "@/lib/analysis-store";
import { listDebts } from "@/lib/debts";
import { listCustomCategories, loadCatOpts } from "@/lib/cat-store";
import { CATEGORIES, autoCategory, categorize, patternMatches, spendingByCategory, type CatOpts, type CategoryKey } from "@/lib/categories";
import { loadTags, listOneOffTags } from "@/lib/tag-store";
import { countMode } from "@/lib/analysis";
import { listCredits } from "@/lib/credit-store";
import { todayRome } from "@/lib/history";
import { Icon, type IconName } from "@/app/icons";
import { displayParty, partyKey } from "@/lib/party";
import type { Movement } from "@/lib/flows";
import { unsortedParties } from "@/lib/suggest-category";

export const dynamic = "force-dynamic";

const eur = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" }).format(n);
const shortDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("it-IT", { day: "numeric", month: "short", timeZone: "UTC" });

/** Correggi la categoria di una controparte: vale per tutti i suoi movimenti, passati e futuri. */
export default async function CategoriesPage({ searchParams }: PageProps<"/categorie">) {
  const sp = await searchParams;
  const party = typeof sp.p === "string" ? sp.p.slice(0, 120) : null;
  const error = typeof sp.error === "string" ? sp.error : null;
  const ok = typeof sp.ok === "string" ? sp.ok : null;

  let moves: Movement[] = [];
  let raw: Movement[] = [];
  let cat: CatOpts = {};
  let tagged = new Map<string, string[]>();
  let oneOffTags: string[] = [];
  let splitCount = 0;
  let loadError: string | null = null;
  if (hasStore()) {
    try {
      const psu = psuHeadersFrom(await headers());
      [raw, cat, oneOffTags, splitCount] = await Promise.all([
        listSessions().then((s) => (s.length ? loadMovements(psu).then((r) => r.moves) : [])),
        listDebts().then(loadCatOpts),
        listOneOffTags().catch(() => []),
        listCredits().then((c) => new Set(c.filter((x) => x.moveId && !x.closed).map((x) => x.moveId)).size).catch(() => 0),
      ]);
      [moves, tagged] = await Promise.all([analysisMoves(raw), loadTags(raw).catch(() => new Map<string, string[]>())]);
    } catch (e) {
      loadError = e instanceof Error ? e.message : String(e);
    }
  }
  const rules = cat.rules ?? {};
  const patterns = cat.patterns ?? [];
  const custom: Record<string, { label: string; color: number }> = hasStore() ? await listCustomCategories().catch(() => ({})) : {};
  const keys = Object.keys(CATEGORIES) as CategoryKey[];
  const outs = moves.filter((m) => m.kind === "out" && m.currency === "EUR");
  const matchCount = (p: (typeof patterns)[number]) => outs.filter((m) => patternMatches(p, m)).length;
  const hasRule = (word: string) => patterns.some((p) => p.pattern.toLowerCase().includes(word));
  const suggestions = [
    { pattern: "Bim*", category: "spesa" as CategoryKey, why: "capsule Nespresso comprate da Bim: sono spesa, non shopping" },
    { pattern: "Nespresso*", category: "spesa" as CategoryKey, why: "capsule del caffè" },
  ].filter((x) => !hasRule(x.pattern.replace("*", "").toLowerCase()));
  const key = party ? partyKey(party) : null;
  const same = key ? moves.filter((m) => m.kind === "out" && m.currency === "EUR" && partyKey(m.party) === key) : [];
  const sample = same[0] ?? (party ? { party, amount: -1, currency: "EUR" } : null);
  const current = sample ? categorize(sample, cat) : null;
  const auto = sample ? autoCategory(sample, cat) : null;
  const manual = key ? rules[key] ?? null : null;
  // Un esempio di nome per ogni correzione, dai movimenti letti
  const nameOf = new Map<string, string>();
  for (const m of moves) {
    const k = partyKey(m.party);
    if (rules[k] && !nameOf.has(k)) nameOf.set(k, displayParty(m.party));
  }
  const ruleList = Object.entries(rules).sort(([a], [b]) => a.localeCompare(b));


  // Quanto c'è in ogni categoria negli ultimi 3 mesi (la tua quota, una tantum comprese)
  const today = todayRome();
  const since = new Date(Date.parse(`${today}T00:00:00Z`) - 90 * 86_400_000).toISOString().slice(0, 10);
  const unsorted = unsortedParties(moves, cat, since);
  const totals = new Map(spendingByCategory(moves, since, today, cat).map((t) => [t.key, t]));
  const catKeys = (Object.keys(CATEGORIES) as CategoryKey[]).sort((a, b) => (totals.get(b)?.total ?? 0) - (totals.get(a)?.total ?? 0));
  // Quante spese sono fuori dai conti, e come
  const modes = raw.map((m) => countMode(tagged.get(m.id) ?? [], oneOffTags));
  const excluded = modes.filter((x) => x === "non-contare").length;
  const oneOffs = modes.filter((x) => x === "una-tantum").length;
  const WAYS: { icon: IconName; title: string; what: string; how: ReactNode; count: ReactNode }[] = [
    {
      icon: "receipt",
      title: "Non contare",
      what: "La spesa sparisce da totali, budget, report, medie e previsioni. Per una spesa che ti rimborsa l’azienda o un acquisto fatto per qualcuno che ti ha già pagato.",
      how: <>Apri il movimento in <Link href="/movimenti">Movimenti</Link> e scegli <strong>Non contare</strong>.</>,
      count: excluded > 0 ? <Link href="/movimenti?etichetta=Non%20contare">{excluded} {excluded === 1 ? "movimento" : "movimenti"}</Link> : "nessuno per ora",
    },
    {
      icon: "suitcase",
      title: "Una tantum",
      what: "Conta nei totali del mese, ma resta fuori da medie, spesa abituale e avvisi del budget. Per un viaggio, un regalo grosso, un telefono nuovo.",
      how: <>Apri il movimento e scegli <strong>Una tantum</strong>, oppure rendi una tantum un’intera etichetta in <Link href="/etichette">Etichette</Link>.</>,
      count: oneOffs > 0 ? <Link href="/movimenti?etichetta=Una%20tantum">{oneOffs} {oneOffs === 1 ? "movimento" : "movimenti"}</Link> : "nessuno per ora",
    },
    {
      icon: "coins",
      title: "Solo la tua quota",
      what: "Per una spesa divisa con altri o anticipata per qualcuno: conta solo la tua parte, e quando ti restituiscono i soldi non è un’entrata.",
      how: <>Apri il movimento e usa <strong>Divisa con altri?</strong> o <strong>Anticipata per qualcuno?</strong>.</>,
      count: splitCount > 0 ? <Link href="/crediti">{splitCount} {splitCount === 1 ? "spesa divisa" : "spese divise"} aperte</Link> : "nessuna aperta",
    },
    {
      icon: "repeat",
      title: "Giroconti",
      what: "I soldi spostati tra i tuoi conti e quelli messi da parte (broker, buoni, salvadanai) non sono spese: Saldi li riconosce da solo.",
      how: <>Li vedi con i filtri <Link href="/movimenti?tipo=internal">Giroconti</Link> e <Link href="/movimenti?tipo=invest">Messi da parte</Link>.</>,
      count: null,
    },
  ];

  return (
    <main className="container">
      <Nav current="/categorie" />
      <h1 className="page-title">Categorie e regole</h1>
      <p className="page-lead">
        Ogni spesa finisce in una categoria: da lì nascono torta, budget, report e avvisi. Qui vedi come Saldi sceglie la categoria, come cambiarla e come togliere
        una spesa dai conti.
      </p>

      {loadError && <div className="notice error">{loadError}</div>}
      {error && <div className="notice error">{error}</div>}
      {ok === "1" && <div className="notice ok">Salvato: vale da subito per tutti i movimenti di questa controparte.</div>}
      {ok === "auto" && <div className="notice ok">Tornata la categoria automatica.</div>}
      {ok?.startsWith("regola") && (
        <div className="notice ok">
          Regola salvata.{ok.includes(":") ? ` Tolte ${ok.split(":")[1]} correzioni a mano che la contraddicevano.` : ""}
        </div>
      )}
      {ok === "categoria" && <div className="notice ok">Categoria creata: ora puoi sceglierla per le controparti e nelle regole.</div>}
      {ok === "tolta" && <div className="notice ok">Tolta.</div>}

      {party && key && current && (
        <form className="card form-grid" method="post" action="/api/categories">
          <div className="form-title">{displayParty(party)}</div>
          <p className="form-hint" style={{ margin: 0 }}>
            {manual ? (
              <>Corretta a mano in <strong>{CATEGORIES[manual].label}</strong>; quella automatica sarebbe {CATEGORIES[auto!].label}.</>
            ) : (
              <>Adesso è in <strong>{CATEGORIES[current].label}</strong> (automatica).</>
            )}{" "}
            Vale per i movimenti riconosciuti come «{key}».
          </p>
          <input type="hidden" name="key" value={key} />
          <input type="hidden" name="party" value={party} />
          <fieldset className="cat-pick">
            <legend className="sr-only">Categoria</legend>
            {keys.map((k) => (
              <label key={k} className="cat-opt">
                <input type="radio" name="category" value={k} defaultChecked={k === current} />
                <span className={`swatch c${CATEGORIES[k].color}`} aria-hidden />
                {CATEGORIES[k].label}
              </label>
            ))}
          </fieldset>
          <button className="btn btn-primary" type="submit">Salva per tutti</button>
          {manual && (
            <button className="btn btn-ghost" type="submit" name="reset" value="1" formNoValidate>
              Torna alla categoria automatica
            </button>
          )}
          {same.length > 0 && (
            <div className="tx-list">
              <div className="due-head">{same.length === 1 ? "Il movimento" : `I ${same.length} movimenti`} di questa controparte negli ultimi mesi</div>
              {same.slice(0, 20).map((m) => (
                <div key={m.id} className="tx">
                  <span className="tx-party">{m.party}</span>
                  <span className="tx-meta">{shortDate(m.date)}, {m.account}</span>
                  <span className="tx-amount">{eur(m.amount)}</span>
                </div>
              ))}
            </div>
          )}
        </form>
      )}

      {unsorted.list.length > 0 && !party && (
        <Link className="card tap-card" href="/categorie/altro">
          <span className="rec-main">
            <strong>Riordina “Altro”</strong>
            <span className="rec-meta">
              {unsorted.list.length === 1 ? "Un negozio non riconosciuto" : `${unsorted.list.length} negozi non riconosciuti`} negli ultimi 3 mesi
            </span>
          </span>
          <span className="cat-amt">{eur(unsorted.total)}</span>
        </Link>
      )}

      <section className="card chart-card" aria-labelledby="how-title">
        <div className="chart-title" id="how-title">Come sceglie la categoria</div>
        <p className="chart-note">Tre livelli: vince quello più in basso.</p>
        <ol className="how-steps">
          <li>
            <span className="how-n" aria-hidden>1</span>
            <span className="how-main">
              <strong>Da sola</strong>
              <span>Saldi riconosce il nome dell’esercente: Esselunga è Spesa, Enel è Casa e bollette, Netflix è Abbonamenti. Quello che non riconosce va in Altro.</span>
            </span>
          </li>
          <li>
            <span className="how-n" aria-hidden>2</span>
            <span className="how-main">
              <strong>Le tue regole per nome</strong>
              <span>
                «Tutto quello che comincia con Bim va in Spesa». Valgono per tutti i movimenti con quel nome, anche quelli futuri.{" "}
                {patterns.length > 0 ? <a href="#regole">Ne hai {patterns.length}</a> : <a href="#regole">Aggiungine una</a>}.
              </span>
            </span>
          </li>
          <li>
            <span className="how-n" aria-hidden>3</span>
            <span className="how-main">
              <strong>Le tue correzioni</strong>
              <span>
                Tocchi la categoria di un movimento in <Link href="/movimenti">Movimenti</Link> e scegli quella giusta: vale per tutti i movimenti di quell’esercente.{" "}
                {ruleList.length > 0 && <a href="#correzioni">Ne hai {ruleList.length}</a>}
              </span>
            </span>
          </li>
        </ol>
      </section>

      <section className="card chart-card" aria-labelledby="out-title" id="escludere">
        <div className="chart-title" id="out-title">Togliere una spesa dai conti</div>
        <p className="chart-note">Quattro modi, dal più netto al più leggero. Il movimento resta sempre nella lista dei movimenti.</p>
        <div className="ways">
          {WAYS.map((w) => (
            <div key={w.title} className="way">
              <span className="icon-bubble tone-s1" aria-hidden><Icon name={w.icon} size={20} /></span>
              <div className="way-main">
                <div className="way-head">
                  <strong>{w.title}</strong>
                  {w.count && <span className="way-count">{w.count}</span>}
                </div>
                <p>{w.what}</p>
                <p className="way-how">{w.how}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="card chart-card" aria-labelledby="cats-title">
        <div className="chart-title" id="cats-title">Le categorie</div>
        <p className="chart-note">Quanto hai speso in ognuna negli ultimi 3 mesi. Tocca per vedere i movimenti.</p>
        <div className="cat-list">
          {catKeys.map((k) => {
            const t = totals.get(k);
            return (
              <Link key={k} className="cat-row" href={`/movimenti?cat=${k}`}>
                <span className={`swatch c${CATEGORIES[k].color}`} aria-hidden />
                <span className="cat-name">
                  {CATEGORIES[k].label}
                  {k.startsWith("x_") && <span className="tx-tag">tua</span>}
                </span>
                <span className="cat-n">{t ? `${t.moves.length} ${t.moves.length === 1 ? "spesa" : "spese"}` : "—"}</span>
                <span className="cat-amt">{t ? eur(t.total) : ""}</span>
              </Link>
            );
          })}
        </div>
        <details className="cat-more">
          <summary>Crea o togli una categoria tua</summary>
          <p className="chart-note">Per esempio “Caffè”, “Animali”, “Regali”: compaiono in torta, budget, report e nel connettore di Claude.</p>
        {Object.keys(custom).length > 0 && (
          <div className="tx-list">
            {Object.entries(custom).map(([k, c]) => (
              <div key={k} className="rule">
                <span className={`swatch c${c.color}`} aria-hidden />
                <span className="rule-main">
                  <span className="tx-party">{c.label}</span>
                  <span className="rec-meta">«{k}»</span>
                </span>
                <form method="post" action="/api/categories">
                  <input type="hidden" name="action" value="custom-remove" />
                  <input type="hidden" name="key" value={k} />
                  <button className="btn btn-ghost danger" type="submit" title="Toglie anche regole e correzioni che ci portavano">
                    Togli
                  </button>
                </form>
              </div>
            ))}
          </div>
        )}
        <form className="tag-add" method="post" action="/api/categories" style={{ marginTop: 8 }}>
          <input type="hidden" name="action" value="custom-add" />
          <input name="label" required maxLength={30} placeholder="es. Caffè" aria-label="Nome della nuova categoria" />
          <button className="btn btn-ghost" type="submit">Crea</button>
        </form>
        </details>
      </section>

      <section className="card chart-card" id="regole" aria-labelledby="rules-title">
        <div className="chart-title" id="rules-title">Regole per nome</div>
        <p className="chart-note">
          Per mettere in una categoria tutti i movimenti con un certo nome. Scrivi il nome con <code>*</code> al posto di “qualsiasi cosa”: <code>Bim*</code> prende Bim,
          Bim Market, Bimbo Store.
        </p>
        {patterns.length > 0 && (
          <div className="tx-list">
            {patterns.map((p) => (
              <div key={p.id} className="rule">
                <span className={`swatch c${CATEGORIES[p.category]?.color ?? 0}`} aria-hidden />
                <span className="rule-main">
                  <span className="tx-party">
                    {p.pattern} → {CATEGORIES[p.category]?.label ?? p.category}
                  </span>
                  <span className="rec-meta">
                    {p.field === "descrizione" ? "nella descrizione" : "nel nome"}, {p.since ? `dal ${shortDate(p.since)}` : "anche sui movimenti passati"} ·{" "}
                    {matchCount(p)} movimenti negli ultimi mesi
                  </span>
                </span>
                <form method="post" action="/api/categories">
                  <input type="hidden" name="action" value="pattern-remove" />
                  <input type="hidden" name="id" value={p.id} />
                  <button className="btn btn-ghost danger" type="submit">Togli</button>
                </form>
              </div>
            ))}
          </div>
        )}
        {suggestions.length > 0 && (
          <div className="tx-list">
            <div className="due-head">Suggerite</div>
            {suggestions.map((x) => (
              <form key={x.pattern} className="rule" method="post" action="/api/categories">
                <input type="hidden" name="action" value="pattern-add" />
                <input type="hidden" name="pattern" value={x.pattern} />
                <input type="hidden" name="category" value={x.category} />
                <input type="hidden" name="past" value="on" />
                <span className={`swatch c${CATEGORIES[x.category].color}`} aria-hidden />
                <span className="rule-main">
                  <span className="tx-party">
                    {x.pattern} → {CATEGORIES[x.category].label}
                  </span>
                  <span className="rec-meta">{x.why}</span>
                </span>
                <button className="btn btn-ghost" type="submit">Aggiungi</button>
              </form>
            ))}
          </div>
        )}
        <details className="cat-more" open={patterns.length === 0}>
          <summary>Aggiungi una regola</summary>
          <form className="form-grid" method="post" action="/api/categories" style={{ marginTop: 8 }}>
            <input type="hidden" name="action" value="pattern-add" />
            <label>
              Il nome
              <input name="pattern" required maxLength={120} placeholder="es. Bim*" />
            </label>
            <label>
              Dove cercarlo
              <select name="field" defaultValue="controparte">
                <option value="controparte">Nel nome dell’esercente</option>
                <option value="descrizione">Anche dentro la descrizione o la causale</option>
              </select>
            </label>
            <label>
              Va in
              <select name="category" defaultValue="spesa">
                {keys.map((k) => (
                  <option key={k} value={k}>
                    {CATEGORIES[k].label}
                  </option>
                ))}
              </select>
            </label>
            <label className="check">
              <input type="checkbox" name="past" defaultChecked />
              Anche per i movimenti passati (toglie le correzioni a mano che dicono il contrario)
            </label>
            <button className="btn btn-primary" type="submit">Aggiungi la regola</button>
            <p className="form-hint" style={{ margin: 0 }}>
              Per esperti: un’espressione regolare tra barre, come <code>/nespresso|caffitaly/</code>, cerca più nomi insieme.
            </p>
          </form>
        </details>
      </section>

      <section className="card chart-card" id="correzioni" aria-labelledby="fix-title">
        <div className="chart-title" id="fix-title">Le tue correzioni</div>
        {ruleList.length === 0 ? (
          <p className="chart-note" style={{ marginBottom: 0 }}>Nessuna: tutte le categorie vengono dal riconoscimento automatico o dalle regole. Per correggere, tocca la categoria di un movimento in Movimenti.</p>
        ) : (
          <div className="tx-list">
            {ruleList.map(([k, c]) => (
              <div key={k} className="rule">
                <span className={`swatch c${CATEGORIES[c]?.color ?? 0}`} aria-hidden />
                <span className="rule-main">
                  <span className="tx-party">{nameOf.get(k) ?? k}</span>
                  <span className="rec-meta">«{k}» → {CATEGORIES[c]?.label ?? c}</span>
                </span>
                <form method="post" action="/api/categories">
                  <input type="hidden" name="key" value={k} />
                  <input type="hidden" name="category" value="auto" />
                  <button className="btn btn-ghost danger" type="submit">Togli</button>
                </form>
              </div>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
