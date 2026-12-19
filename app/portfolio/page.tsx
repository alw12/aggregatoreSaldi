import Link from "next/link";
import { Nav } from "@/app/nav";
import { AddFold } from "@/app/add-fold";
import {
  ASSET_CLASSES,
  BROKERS,
  DEFAULT_BROKER,
  byAssetClass,
  byInstrument,
  isBroker,
  loadPortfolio,
  type AssetClass,
  type HoldingView,
} from "@/lib/portfolio";
import { tickerOf } from "@/lib/screen-view";
import { GainPill, HeroCard, RowFold, StackBar } from "@/app/screen-ui";
import type { CSSProperties } from "react";
import { ImportForm } from "./import-form";

export const dynamic = "force-dynamic";

const eur = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" }).format(n);
const num = (n: number) => new Intl.NumberFormat("it-IT", { maximumFractionDigits: 6 }).format(n);
const pct = (n: number) => new Intl.NumberFormat("it-IT", { style: "percent", maximumFractionDigits: 1, signDisplay: "always" }).format(n);
const signed = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always", signDisplay: "always" }).format(n);
const it = (n: number | null | undefined) => (n != null ? String(n).replace(".", ",") : undefined);

/** Un colore per tipo di investimento: lo stesso nel tondo della posizione e nella barra divisa. */
const CLASS_COLOR: Record<AssetClass, string> = {
  azioni: "var(--c1)",
  obbligazioni: "var(--c3)",
  oro: "var(--c4)",
  materie: "var(--c2)",
  crypto: "var(--c7)",
  altro: "var(--c0)",
};

/** Totali di un gruppo; costo e guadagno solo sulle posizioni con prezzo di carico. */
function totals(list: HoldingView[]) {
  const value = list.reduce((s, h) => s + (h.value ?? 0), 0);
  const withCost = list.filter((h) => h.cost !== null && h.value !== null);
  const cost = withCost.reduce((s, h) => s + (h.cost ?? 0), 0);
  const gain = withCost.reduce((s, h) => s + (h.gain ?? 0), 0);
  return { value, cost: withCost.length ? cost : null, gain: withCost.length ? gain : null, partial: withCost.length < list.length };
}

const editKey = (h: Pick<HoldingView, "broker" | "id">) => `${h.broker}:${h.id}`;

export default async function PortfolioPage({ searchParams }: PageProps<"/portfolio">) {
  const sp = await searchParams;
  const error = typeof sp.error === "string" ? sp.error : null;
  const warning = typeof sp.warning === "string" ? sp.warning : null;
  // "vedi" filtra la lista per broker; "broker" è quello dell'ultimo salvataggio, per il modulo
  const only = isBroker(sp.vedi) ? sp.vedi : null;
  const editId = typeof sp.edit === "string" ? sp.edit : null;

  let holdings: HoldingView[] = [];
  let loadError: string | null = null;
  try {
    holdings = await loadPortfolio();
  } catch (e) {
    loadError = e instanceof Error ? e.message : String(e);
  }
  const editing = editId ? holdings.find((h) => editKey(h) === editId) ?? null : null;
  const lastBroker = editing?.broker ?? only ?? (isBroker(sp.broker) ? sp.broker : DEFAULT_BROKER);
  const all = totals(holdings);
  const used = BROKERS.filter((b) => holdings.some((h) => h.broker === b));
  // Un riquadro per broker; senza posizioni si mostra solo quello predefinito, per l'invito ad aggiungere
  const groups = BROKERS.map((broker) => ({ broker, items: holdings.filter((h) => h.broker === broker) }))
    .filter((g) => g.items.length > 0 || (holdings.length === 0 && g.broker === DEFAULT_BROKER))
    .filter((g) => !only || g.broker === only);
  const multi = used.length > 1;
  const instruments = byInstrument(holdings);
  // Lo stesso strumento su più broker: nel dettaglio una nota con gli altri broker e il totale
  const shared = new Map(instruments.filter((i) => new Set(i.brokers).size > 1).map((i) => [i.id, i]));
  const classes = byAssetClass(holdings);

  return (
    <main className="container">
      <Nav current="/portfolio" />
      <h1 className="page-title">Portafoglio</h1>

      {error && <div className="notice error">{error}</div>}
      {warning && <div className="notice">{warning}</div>}
      {loadError && <div className="notice error">{loadError}</div>}

      {holdings.length > 0 && (
        <HeroCard
          label="Valore del portafoglio"
          value={eur(all.value)}
          stamp={`${holdings.length} ${holdings.length === 1 ? "posizione" : "posizioni"}${multi ? ` · ${used.length} broker` : ""}`}
          chips={
            <>
              {all.gain !== null && all.cost ? (
                <span className="chip">
                  <span className={`delta ${all.gain >= 0 ? "better" : "worse"}`}>
                    {all.gain >= 0 ? "▲" : "▼"} {signed(all.gain)} ({pct(all.gain / all.cost)})
                  </span>
                </span>
              ) : null}
              {all.cost !== null && (
                <span className="chip">
                  Investiti <span className="hero-alt-value">{eur(all.cost)}</span>
                  {all.partial ? " (con prezzo di carico)" : ""}
                </span>
              )}
            </>
          }
        />
      )}

      {holdings.some((h) => (h.value ?? 0) > 0) && (
        <section className="card chart-card">
          {classes.length > 1 ? (
            <StackBar caption="Per tipo di investimento" rows={classes.map((c) => ({ key: c.cls, label: c.label, value: c.value, color: CLASS_COLOR[c.cls] }))} />
          ) : (
            <StackBar caption={multi ? "Dove sono investiti, sommando i broker" : "Dove sono investiti"} rows={instruments.map((i) => ({ key: i.id, label: i.name, value: i.value }))} />
          )}
          {classes.length > 1 && <p className="chart-note" style={{ margin: "12px 0 0" }}>Il tipo è dedotto dal nome; se è sbagliato, cambialo da Modifica sulla posizione.</p>}
        </section>
      )}

      {multi && (
        <nav className="periods" aria-label="Broker">
          <Link className="period" href="/portfolio" aria-current={!only ? "page" : undefined}>Tutti</Link>
          {used.map((b) => (
            <Link key={b} className="period" href={`/portfolio?vedi=${encodeURIComponent(b)}`} aria-current={only === b ? "page" : undefined}>{b}</Link>
          ))}
        </nav>
      )}

      {groups.map(({ broker, items }) => {
        const t = totals(items);
        return (
          <section key={broker} className="card bank">
            <div className="bank-head">
              <div>
                <div className="bank-name">{broker}</div>
                {items.length > 0 && <div className="bank-meta">{items.length} {items.length === 1 ? "posizione" : "posizioni"}</div>}
              </div>
              <div className="row-end">
                <div className="bank-sum">{eur(t.value)}</div>
                <GainPill gain={t.gain} cost={t.cost} />
              </div>
            </div>
            {items.length === 0 && <p className="bank-meta">Nessuna posizione. Aggiungi la prima qui sotto.</p>}
            {[...items].sort((a, b) => (b.value ?? 0) - (a.value ?? 0)).map((h) => {
              const also = shared.get(h.id);
              return (
                <RowFold
                  key={h.id}
                  head={
                    <>
                      <span className="tx-avatar sq" style={{ "--av": CLASS_COLOR[h.cls] } as CSSProperties} aria-hidden>{tickerOf(h)}</span>
                      <span className="row-main">
                        <span className="row-title">{h.name}</span>
                        <span className="row-sub">
                          {num(h.qty)} quote{h.price !== null && <> · {eur(h.price)}</>}
                        </span>
                      </span>
                      <span className="row-end">
                        {h.value !== null ? <span className="amount">{eur(h.value)}</span> : <span className="err">{h.error ?? "Prezzo non disponibile"}</span>}
                        <GainPill gain={h.gain} cost={h.cost} />
                      </span>
                    </>
                  }
                >
                  <div>
                    {h.id}
                    {h.symbol && h.symbol !== h.id ? ` · ${h.symbol}` : ""} · {ASSET_CLASSES[h.cls]}
                  </div>
                  {h.price !== null && (
                    <div>
                      Prezzo <strong>{eur(h.price)}</strong>
                      {h.priceSource === "manuale" ? " (inserito a mano)" : ""}
                    </div>
                  )}
                  {h.avgCost ? (
                    <div>
                      Carico medio <strong>{eur(h.avgCost)}</strong>
                      {h.cost !== null && <>, investiti <strong>{eur(h.cost)}</strong></>}
                      {h.gain !== null && <>, {h.gain >= 0 ? "guadagno" : "perdita"} <strong>{signed(h.gain)}</strong></>}
                    </div>
                  ) : (
                    <div>Senza prezzo di carico: aggiungilo da Modifica per vedere guadagno e perdita.</div>
                  )}
                  {also && (
                    <div className="shared-note">
                      Anche su {[...new Set(also.brokers)].filter((b) => b !== h.broker).join(" e ")}: in tutto {num(also.qty)} quote, {eur(also.value)}
                    </div>
                  )}
                  <div className="row-actions">
                    <Link className="btn btn-ghost" href={`/portfolio?edit=${encodeURIComponent(editKey(h))}${only ? `&vedi=${encodeURIComponent(only)}` : ""}#modulo`}>Modifica</Link>
                    <form method="post" action="/api/portfolio">
                      <input type="hidden" name="action" value="delete" />
                      <input type="hidden" name="broker" value={h.broker} />
                      <input type="hidden" name="id" value={h.id} />
                      <button className="btn btn-ghost danger" type="submit">Elimina</button>
                    </form>
                  </div>
                </RowFold>
              );
            })}
          </section>
        );
      })}

      <AddFold title={editing ? `Modifica ${editing.name}` : "Aggiungi o aggiorna posizione"} open={!!editing || holdings.length === 0}>
        <form key={editing ? editKey(editing) : "new"} className="form-grid" method="post" action="/api/portfolio">
          <p className="form-hint">
            Per aggiornare dopo un acquisto del PAC, reinserisci lo stesso ISIN e broker con le quote totali nuove.
            Le posizioni Scalable si aggiornano anche da sole, con la sincronizzazione automatica.
          </p>
          {/* In modifica broker e ISIN restano quelli della posizione: sono la sua chiave, cambiarli ne creerebbe una seconda */}
          {editing && <input type="hidden" name="broker" value={editing.broker} />}
          <label>
            Broker
            <select name={editing ? undefined : "broker"} defaultValue={lastBroker} disabled={!!editing}>
              {BROKERS.map((b) => (
                <option key={b} value={b}>{b}</option>
              ))}
            </select>
          </label>
          <label>
            ISIN o simbolo
            <input name="id" required placeholder="es. IE00B44Z5B48, per Bitcoin BTC-EUR" autoCapitalize="characters" defaultValue={editing?.id} readOnly={!!editing} />
          </label>
          {editing && <p className="form-hint">Per spostarla su un altro broker, eliminala e aggiungila di nuovo.</p>}
          <label>
            Quote totali possedute
            <input name="qty" required inputMode="decimal" placeholder="es. 12,3456" defaultValue={it(editing?.qty)} />
          </label>
          <label>
            Prezzo medio di carico in € (facoltativo, per vedere guadagno e perdita)
            <input name="avgCost" inputMode="decimal" placeholder="es. 98,40" defaultValue={it(editing?.avgCost)} />
          </label>
          <label>
            Tipo
            <select name="assetClass" defaultValue={editing?.assetClass ?? ""}>
              <option value="">Automatico (dal nome)</option>
              {Object.entries(ASSET_CLASSES).map(([k, label]) => (
                <option key={k} value={k}>{label}</option>
              ))}
            </select>
          </label>
          <label>
            Nome (facoltativo)
            <input name="name" placeholder="es. MSCI ACWI" defaultValue={editing?.name} />
          </label>
          <label>
            Prezzo manuale in € (facoltativo, usato se il prezzo live non è disponibile)
            <input name="manualPrice" inputMode="decimal" placeholder="es. 245,10" defaultValue={it(editing?.manualPrice)} />
          </label>
          <button className="btn btn-primary" type="submit">Salva</button>
          {editing && <Link className="btn btn-ghost" href={only ? `/portfolio?vedi=${encodeURIComponent(only)}` : "/portfolio"}>Annulla</Link>}
        </form>
      </AddFold>
      <ImportForm brokers={BROKERS} defaultBroker={lastBroker} />
    </main>
  );
}
