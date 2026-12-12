import Link from "next/link";
import { headers } from "next/headers";
import { Nav } from "@/app/nav";
import { psuHeadersFrom } from "@/lib/data";
import { hasStore, listSessions } from "@/lib/store";
import { loadMovements } from "@/lib/transactions";
import { analysisMoves } from "@/lib/analysis-store";
import { listDebts } from "@/lib/debts";
import { listCustomCategories, loadCatOpts } from "@/lib/cat-store";
import { CATEGORIES, autoCategory, categorize, patternMatches, type CatOpts, type CategoryKey } from "@/lib/categories";
import { displayParty, partyKey } from "@/lib/party";
import type { Movement } from "@/lib/flows";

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
  let cat: CatOpts = {};
  let loadError: string | null = null;
  if (hasStore()) {
    try {
      const psu = psuHeadersFrom(await headers());
      [moves, cat] = await Promise.all([
        listSessions().then((s) => (s.length ? loadMovements(psu).then((r) => analysisMoves(r.moves)) : [])),
        listDebts().then(loadCatOpts),
      ]);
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

  return (
    <main className="container">
      <Nav current="/movimenti" />
      <h1 className="page-title">Categorie</h1>
      <p className="page-lead">
        Una correzione vale per tutti i movimenti della stessa controparte, passati e futuri: torta, budget, avvisi e CSV. Qui sotto anche le regole per nome
        (es. tutto quello che comincia con “Bim”) e le categorie tue. Per correggere un movimento,
        toccalo in <Link href="/movimenti">Movimenti</Link>.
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

      <section className="card chart-card">
        <div className="chart-title">Regole</div>
        <p className="chart-note">
          Una regola mette in una categoria tutti i movimenti il cui nome corrisponde: <code>Bim*</code> (con * e ? come jolly, senza maiuscole) o un’espressione regolare
          tra barre, <code>/nespresso|caffitaly/</code>. Vincono sulle categorie automatiche; le correzioni di una singola controparte vincono sulle regole.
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
        <form className="form-grid" method="post" action="/api/categories" style={{ marginTop: 10 }}>
          <input type="hidden" name="action" value="pattern-add" />
          <label>
            Nome o pattern
            <input name="pattern" required maxLength={120} placeholder="es. Bim* oppure /nespresso/" />
          </label>
          <label>
            Dove cercarlo
            <select name="field" defaultValue="controparte">
              <option value="controparte">Nel nome della controparte (tutto il nome)</option>
              <option value="descrizione">In qualsiasi punto della descrizione o causale</option>
            </select>
          </label>
          <label>
            Categoria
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
            Applica anche ai movimenti passati (toglie le correzioni a mano che la contraddicono)
          </label>
          <button className="btn btn-primary" type="submit">Aggiungi la regola</button>
        </form>
      </section>

      <section className="card chart-card">
        <div className="chart-title">Categorie personalizzate</div>
        {Object.keys(custom).length === 0 ? (
          <p className="chart-note">Nessuna. Per esempio “Caffè”, “Animali”, “Regali”: compaiono in torta, budget, report e nel connettore di Claude.</p>
        ) : (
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
        <form className="tag-add" method="post" action="/api/categories" style={{ marginTop: 10 }}>
          <input type="hidden" name="action" value="custom-add" />
          <input name="label" required maxLength={30} placeholder="es. Caffè" aria-label="Nome della nuova categoria" />
          <button className="btn btn-ghost" type="submit">Crea</button>
        </form>
      </section>

      <section className="card chart-card">
        <div className="chart-title">Le tue correzioni</div>
        {ruleList.length === 0 ? (
          <p className="chart-note" style={{ marginBottom: 0 }}>Nessuna: tutte le categorie sono quelle automatiche.</p>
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
