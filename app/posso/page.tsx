import Link from "next/link";
import { headers } from "next/headers";
import { Nav } from "@/app/nav";
import { TrendChart } from "@/app/trend-chart";
import { psuHeadersFrom } from "@/lib/data";
import { hasStore } from "@/lib/store";
import { loadOverview, type Overview } from "@/lib/overview";
import { todayRome } from "@/lib/history";
import { parseNumber } from "@/lib/parse";
import { CATEGORIES, isCategory, type CategoryKey } from "@/lib/categories";
import { affordReason, MAX_MONTHS, VERDICT_TITLE, type Purchase } from "@/lib/afford";
import { checkPurchase, type AffordResult } from "@/lib/afford-store";

export const dynamic = "force-dynamic";

const eur0 = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: "always" }).format(n);
const eur = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" }).format(n);
const dayShort = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("it-IT", { day: "numeric", month: "short", timeZone: "UTC" });
const monthLabel = (ym: string) => new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("it-IT", { month: "long", year: "numeric", timeZone: "UTC" });

/** Una spesa che stai pensando di fare: cosa cambia nel saldo, nel budget e negli obiettivi. Non salva niente. */
export default async function AffordPage({ searchParams }: PageProps<"/posso">) {
  const sp = await searchParams;
  const str = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string).trim() : "");
  const asked = !!str("prezzo");
  const price = parseNumber(str("prezzo"));
  const months = str("rate") ? Number(str("rate")) : 1;
  const chosen = str("cat");
  const today = todayRome();
  let error: string | null = null;
  let o: Overview | null = null;
  let answer: AffordResult | null = null;
  const purchase: Purchase = { name: str("cosa").slice(0, 60) || "Acquisto", price: price ?? 0, months };
  if (asked && !(price !== null && price > 0 && price <= 1_000_000)) error = "Scrivi un prezzo valido, per esempio 300 oppure 49,90";
  else if (asked && !(Number.isInteger(months) && months >= 1 && months <= MAX_MONTHS)) error = `Le rate vanno da 1 a ${MAX_MONTHS}`;
  if (hasStore()) {
    try {
      o = await loadOverview(psuHeadersFrom(await headers()));
      if (asked && !error && !o.isEmpty) answer = await checkPurchase(purchase, o, today, isCategory(chosen) ? (chosen as CategoryKey) : undefined);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
  }
  const a = answer?.result ?? null;

  return (
    <main className="container">
      <Nav current="/posso" />
      <h1 className="page-title">Posso permettermelo?</h1>
      <p className="page-lead">Scrivi cosa vorresti comprare: ti dico come cambiano saldo, budget e obiettivi. Non salvo niente.</p>

      {error && <div className="notice error">{error}</div>}
      {o?.isEmpty && (
        <div className="card empty">
          <p>Per rispondere servono i conti: collega una banca o aggiungi un conto manuale.</p>
          <Link className="btn btn-primary" href="/connect">Collega una banca</Link>
        </div>
      )}

      <form className="card form-grid afford-form" method="get" action="/posso">
        <label className="afford-what">
          Cosa
          <input name="cosa" maxLength={60} placeholder="es. Scarpe da corsa" defaultValue={str("cosa")} />
        </label>
        <label>
          Prezzo (€)
          <input name="prezzo" required inputMode="decimal" placeholder="es. 300" defaultValue={str("prezzo")} />
        </label>
        <label>
          Rate mensili
          <input name="rate" inputMode="numeric" placeholder="1 = subito" defaultValue={months > 1 ? str("rate") : ""} />
        </label>
        <label>
          Categoria
          <select name="cat" defaultValue={chosen}>
            <option value="">Dal nome</option>
            {(Object.keys(CATEGORIES) as CategoryKey[]).map((k) => (
              <option key={k} value={k}>{CATEGORIES[k].label}</option>
            ))}
          </select>
        </label>
        <button className="btn btn-primary" type="submit">{a ? "Ricalcola" : "Calcola"}</button>
      </form>

      {a && answer && (
        <>
          <section className={`card slip-card afford-answer v-${a.verdict}`} aria-label="Risposta">
            <div>
              <h2 className="afford-verdict">{VERDICT_TITLE[a.verdict]}</h2>
              <p className="afford-why">{affordReason(a)}</p>
            </div>
            <dl className="slip-stats">
              <div>
                <dt>Esce oggi</dt>
                <dd>{eur(a.first)}</dd>
                {purchase.months > 1 && <span>poi {purchase.months - 1} {purchase.months === 2 ? "rata" : "rate"} uguali</span>}
              </div>
              <div>
                <dt>Punto più basso</dt>
                <dd>{eur0(a.low.after.balance)}</dd>
                <span>{a.low.after.date === today ? "oggi" : `il ${dayShort(a.low.after.date)}`}, invece di {eur0(a.low.before.balance)}</span>
              </div>
              <div>
                <dt>Tra 30 giorni</dt>
                <dd>{eur0(a.end.after)}</dd>
                <span>invece di {eur0(a.end.before)}</span>
              </div>
            </dl>
          </section>

          <section className="card chart-card">
            <div className="chart-title">{answer.accountName}, comprandolo oggi</div>
            <TrendChart points={a.days.map((d) => ({ date: d.date, value: d.after }))} label="Saldo previsto comprandolo oggi" threshold={a.floor} slot={1} />
            <p className="chart-note" style={{ margin: "8px 0 0" }}>
              La linea tratteggiata è {a.floor > 0 ? "la tua soglia" : "lo zero"}. Conto e soglia si scelgono in <Link href="/previsione">Saldo previsto</Link>.
            </p>
          </section>

          {(a.budget || a.goals.length > 0) && (
            <section className="card slip-card" aria-label="Budget e obiettivi">
              <h2 className="slip-title">Budget e obiettivi</h2>
              <dl className="slip-rows">
                {a.budget && (
                  <div>
                    <dt>{a.budget.label}<small>tetto di {eur0(a.budget.limit)}, speso finora {eur0(a.budget.before)}</small></dt>
                    <dd className={a.budget.after > a.budget.limit ? "neg" : undefined}>{eur0(a.budget.after)}</dd>
                  </div>
                )}
                {a.goals.map((g) => (
                  <div key={g.name}>
                    <dt>{g.name}<small>{g.before ? `ora arrivi a ${monthLabel(g.before)}` : "già raggiunto o senza un ritmo di risparmio"}</small></dt>
                    <dd>{g.delayMonths === null ? (g.after ? monthLabel(g.after) : "nessuna data") : g.delayMonths === 0 ? "non cambia" : `${g.delayMonths} ${g.delayMonths === 1 ? "mese" : "mesi"} dopo`}</dd>
                  </div>
                ))}
              </dl>
              {a.goals.length > 0 && <p className="chart-note" style={{ margin: 0 }}>Per gli obiettivi conto che i soldi li togli da lì, uno alla volta.</p>}
            </section>
          )}
          {!a.budget && <p className="chart-note">La metto in {CATEGORIES[answer.category].label}, che non ha un tetto nel <Link href="/budget">Budget</Link>.</p>}
        </>
      )}
    </main>
  );
}
