import Link from "next/link";
import { AddFold } from "@/app/add-fold";
import { Nav } from "@/app/nav";
import { IconBubble } from "@/app/icons";
import { HeroCard, Progress } from "@/app/screen-ui";
import { loadBonds, type BondView } from "@/lib/bonds";
import { todayRome } from "@/lib/history";
import { bondProgress } from "@/lib/screen-view";

export const dynamic = "force-dynamic";

const eur = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" }).format(n);
const signed = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always", signDisplay: "always" }).format(n);
const num = (n: number) => new Intl.NumberFormat("it-IT", { maximumFractionDigits: 4 }).format(n);
const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("it-IT", { timeZone: "UTC" });
const it = (n: number | null | undefined) => (n != null ? String(n).replace(".", ",") : undefined);

const SOURCE_LABEL: Record<BondView["valueSource"], string> = {
  manuale: "valore inserito",
  scadenza: "stima dal valore a scadenza",
  stima: "stima dal tasso",
  nominale: "nominale, senza interessi",
};
const estimated = (b: BondView) => b.valueSource === "stima" || b.valueSource === "scadenza";

export default async function BondsPage({ searchParams }: PageProps<"/buoni">) {
  const sp = await searchParams;
  const error = typeof sp.error === "string" ? sp.error : null;
  const editId = typeof sp.edit === "string" ? sp.edit : null;
  const today = todayRome();

  let bonds: BondView[] = [];
  let loadError: string | null = null;
  try {
    bonds = await loadBonds();
  } catch (e) {
    loadError = e instanceof Error ? e.message : String(e);
  }
  const total = bonds.reduce((s, b) => s + b.value, 0);
  const capital = bonds.reduce((s, b) => s + b.capital, 0);
  const running = bonds.filter((b) => !b.matured && b.maturityNet !== null);
  // Tutti a scadenza: quelli in corso al loro valore finale, gli altri (scaduti o senza durata) al valore di oggi
  const atMaturity = bonds.reduce((s, b) => s + (running.includes(b) ? (b.maturityNet ?? 0) : b.value), 0);
  const editing = editId ? bonds.find((b) => b.id === editId) ?? null : null;
  const moreOpen = !!editing && [editing.grossRate, editing.maturityYears, editing.maturityValue, editing.manualValue].some((v) => v != null);

  return (
    <main className="container">
      <Nav current="/buoni" />
      <h1 className="page-title">Buoni fruttiferi postali</h1>

      {error && <div className="notice error">{error}</div>}
      {loadError && <div className="notice error">{loadError}</div>}

      {bonds.length > 0 ? (
        <HeroCard
          label="Valore di rimborso oggi"
          value={`${bonds.some(estimated) ? "≈ " : ""}${eur(total)}`}
          stamp={`${bonds.length} ${bonds.length === 1 ? "buono" : "buoni"}`}
          chips={
            <>
              <span className="chip">
                <span className={`delta ${total >= capital ? "better" : "worse"}`}>{signed(total - capital)} di interessi</span>
              </span>
              <span className="chip">
                Sottoscritti <span className="hero-alt-value">{eur(capital)}</span>
              </span>
              {running.length > 0 && (
                <span className="chip">
                  Tutti a scadenza <span className="hero-alt-value">{eur(atMaturity)}</span>
                </span>
              )}
            </>
          }
        />
      ) : (
        !loadError && <div className="card empty"><p>Nessun buono. Aggiungi il primo qui sotto.</p></div>
      )}

      {bonds.map((b) => {
        const road = b.matured ? null : bondProgress(b.subscribedAt, b.maturityYears, today);
        return (
          <section key={b.id} className="card bond">
            <div className="bank-head" style={{ alignItems: "center", justifyContent: "flex-start", gap: 14 }}>
              <IconBubble name="coins" tone="s3" />
              <div className="row-main">
                <div className="bank-name">
                  {b.name}
                  {b.matured && <span className="badge">scaduto</span>}
                </div>
                <div className="bank-meta">
                  {eur(b.capital)} dal {day(b.subscribedAt)}
                  {b.grossRate !== null && <> · {num(b.grossRate)}% lordo</>}
                </div>
              </div>
            </div>

            <div className="bond-figs">
              <span className="now">{estimated(b) ? "≈ " : ""}{eur(b.value)}</span>
              {b.maturityNet !== null && b.maturityDate && !b.matured && (
                <>
                  <span className="arrow" aria-hidden>→</span>
                  <span className="later">{b.maturityValue != null ? "" : "≈ "}{eur(b.maturityNet)} a scadenza</span>
                </>
              )}
            </div>

            {road && (
              <>
                <Progress ratio={road.ratio} label={`${b.name}: anno ${road.year} di ${road.of}`} />
                <div className="bond-meta" style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                  <span>Anno {road.year} di {road.of}</span>
                  {b.maturityDate && <span>scade il {day(b.maturityDate)}</span>}
                </div>
              </>
            )}

            <div className="bond-meta" style={{ marginTop: 6 }}>
              {SOURCE_LABEL[b.valueSource]}
              {b.value !== b.capital && <> · interessi maturati <span className="money">{signed(b.value - b.capital)}</span></>}
              {b.maturityNet !== null && !b.matured && <>, ancora <span className="money">{signed(b.maturityNet - b.value)}</span> fino alla scadenza</>}
            </div>

            {b.looksLikeMaturity && (
              <form method="post" action="/api/balances" className="account-iban estimate" style={{ marginTop: 8 }}>
                Il valore inserito ({eur(b.value)}) è quasi quello a scadenza: così Saldi conta oggi interessi che arriveranno nel{" "}
                {b.maturityDate?.slice(0, 4)}.{" "}
                <input type="hidden" name="kind" value="bond" />
                <input type="hidden" name="id" value={b.id} />
                <input type="hidden" name="next" value="/buoni" />
                <button className="btn btn-ghost" type="submit" name="action" value="maturity">È il valore a scadenza</button>
              </form>
            )}

            <div className="row-actions" style={{ justifyContent: "flex-start", marginTop: 10 }}>
              <Link className="btn btn-ghost" href={`/buoni?edit=${b.id}#modulo`}>Modifica</Link>
              <form method="post" action="/api/bonds">
                <input type="hidden" name="action" value="delete" />
                <input type="hidden" name="id" value={b.id} />
                <button className="btn btn-ghost danger" type="submit">Elimina</button>
              </form>
            </div>
          </section>
        );
      })}

      <AddFold title={editing ? `Modifica ${editing.name}` : "Aggiungi buono"} open={!!editing || bonds.length === 0}>
        <form key={editing?.id ?? "new"} className="form-grid" method="post" action="/api/bonds">
          {editing && <input type="hidden" name="id" value={editing.id} />}
          <label>
            Nome o serie
            <input name="name" placeholder="es. BFP 3x4" defaultValue={editing?.name} />
          </label>
          <label>
            Importo sottoscritto in €
            <input name="capital" required inputMode="decimal" placeholder="es. 5.000" defaultValue={it(editing?.capital)} />
          </label>
          <label>
            Data di sottoscrizione
            <input name="subscribedAt" type="date" required defaultValue={editing?.subscribedAt} />
          </label>
          <details className="more-fields" open={moreOpen}>
            <summary>Altri dettagli: durata, tasso, valori</summary>
            <div className="form-grid">
              <p className="form-hint">
                Poste non espone i buoni via open banking. Se inserisci il valore di rimborso netto di oggi (app BancoPosta ▸ Buoni) uso
                quello; altrimenti lo stimo dal valore netto a scadenza o dal tasso, con interessi composti annui al netto del 12,5%. Non
                mettere il valore a scadenza al posto di quello di oggi: conterebbe già interessi che arriveranno tra anni.
              </p>
              <label>
                Durata in anni
                <input name="maturityYears" inputMode="numeric" placeholder="es. 12" defaultValue={editing?.maturityYears ?? undefined} />
              </label>
              <label>
                Tasso annuo lordo effettivo a scadenza in %
                <input name="grossRate" inputMode="decimal" placeholder="es. 3,25" defaultValue={it(editing?.grossRate)} />
              </label>
              <label>
                Valore netto a scadenza in € (con la durata: da qui stimo il valore di oggi)
                <input name="maturityValue" inputMode="decimal" placeholder="es. 2.492,75" defaultValue={it(editing?.maturityValue)} />
              </label>
              <label>
                Valore di rimborso netto di oggi in € (ha la precedenza sulle stime)
                <input name="manualValue" inputMode="decimal" placeholder="es. 5.312,40" defaultValue={it(editing?.manualValue)} />
              </label>
            </div>
          </details>
          <button className="btn btn-primary" type="submit">Salva</button>
          {editing && <Link className="btn btn-ghost" href="/buoni">Annulla</Link>}
        </form>
      </AddFold>
    </main>
  );
}
