import Link from "next/link";
import { headers } from "next/headers";
import { Nav } from "@/app/nav";
import { psuHeadersFrom } from "@/lib/data";
import { hasStore, listSessions } from "@/lib/store";
import { loadMovements } from "@/lib/transactions";
import { analysisMoves } from "@/lib/analysis-store";
import { listDebts } from "@/lib/debts";
import { loadCatOpts } from "@/lib/cat-store";
import { CATEGORIES, type CategoryKey, type CatOpts } from "@/lib/categories";
import { todayRome } from "@/lib/history";
import { unsortedParties } from "@/lib/suggest-category";
import type { Movement } from "@/lib/flows";

export const dynamic = "force-dynamic";

const eur = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" }).format(n);
const eur0 = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: "always" }).format(n);
const shortDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("it-IT", { day: "numeric", month: "short", timeZone: "UTC" });
const DAYS = 180;
const SHOWN = 30;

/** I negozi che Saldi non ha riconosciuto, dal più caro: una categoria proposta da confermare con un tocco. */
export default async function UnsortedPage({ searchParams }: PageProps<"/categorie/altro">) {
  const sp = await searchParams;
  const done = typeof sp.p === "string" && sp.ok ? sp.p.slice(0, 120) : null;
  let error = typeof sp.error === "string" ? sp.error : null;
  let moves: Movement[] = [];
  let cat: CatOpts = {};
  if (hasStore()) {
    try {
      const psu = psuHeadersFrom(await headers());
      [moves, cat] = await Promise.all([
        listSessions().then((s) => (s.length ? loadMovements(psu).then((r) => analysisMoves(r.moves)) : [])),
        listDebts().then(loadCatOpts),
      ]);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
  }
  const since = new Date(Date.parse(`${todayRome()}T00:00:00Z`) - DAYS * 86_400_000).toISOString().slice(0, 10);
  const { list, total, nameless } = unsortedParties(moves, cat, since);
  const keys = (Object.keys(CATEGORIES) as CategoryKey[]).filter((k) => k !== "altro");

  return (
    <main className="container">
      <Nav current="/categorie/altro" />
      <h1 className="page-title">Riordina “Altro”</h1>
      <p className="page-lead">
        {list.length > 0
          ? `${eur0(total)} in sei mesi in ${list.length === 1 ? "un negozio" : `${list.length} negozi`} che non ho riconosciuto. Una scelta vale per tutte le spese di quel negozio, anche le prossime.`
          : "I negozi che non riconosco finiscono qui, dal più caro."}
      </p>
      {error && <div className="notice error">{error}</div>}
      {done && <div className="notice ok">{done}: categoria salvata.</div>}

      <section className="card">
        {list.length === 0 && <p className="chart-note" style={{ margin: 0 }}>Niente da riordinare: ogni spesa degli ultimi sei mesi ha la sua categoria.</p>}
        <div className="sort-list">
          {list.slice(0, SHOWN).map((u) => (
            <div key={u.key} className="sort-row">
              <div className="sort-head">
                <Link className="sort-name" href={`/movimenti?q=${encodeURIComponent(u.name)}`}>{u.name}</Link>
                <span className="cat-amt">{eur(u.total)}</span>
              </div>
              <p className="rec-meta">
                {u.count === 1 ? `una spesa, ${shortDate(u.last)}` : `${u.count} spese, l’ultima ${shortDate(u.last)}`}
                {u.guess && ` · proposta ${u.guess.why}`}
              </p>
              <div className="sort-acts">
                {u.guess && (
                  <form method="post" action="/api/categories">
                    <input type="hidden" name="back" value="altro" />
                    <input type="hidden" name="key" value={u.key} />
                    <input type="hidden" name="party" value={u.name} />
                    <button className="btn btn-primary" type="submit" name="category" value={u.guess.category}>È {CATEGORIES[u.guess.category].label}</button>
                  </form>
                )}
                <form className="sort-pick" method="post" action="/api/categories">
                  <input type="hidden" name="back" value="altro" />
                  <input type="hidden" name="key" value={u.key} />
                  <input type="hidden" name="party" value={u.name} />
                  <select name="category" required defaultValue="" aria-label={`Categoria di ${u.name}`}>
                    <option value="" disabled>{u.guess ? "Un’altra…" : "Scegli…"}</option>
                    {keys.map((k) => <option key={k} value={k}>{CATEGORIES[k].label}</option>)}
                    <option value="altro">Lascia in Altro</option>
                  </select>
                  <button className="btn btn-ghost" type="submit">Salva</button>
                </form>
              </div>
            </div>
          ))}
        </div>
        {list.length > SHOWN && <p className="chart-note" style={{ margin: "16px 0 0" }}>E altri {list.length - SHOWN}: compaiono man mano che sistemi questi.</p>}
        {nameless > 0 && <p className="chart-note" style={{ margin: "16px 0 0" }}>{nameless === 1 ? "Una spesa non ha" : `${nameless} spese non hanno`} un nome riconoscibile: si {nameless === 1 ? "cambia" : "cambiano"} con una regola in <Link href="/categorie#regole">Categorie e regole</Link>.</p>}
      </section>
    </main>
  );
}
