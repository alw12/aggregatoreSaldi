import Link from "next/link";
import { AddFold } from "@/app/add-fold";
import { Nav } from "@/app/nav";
import { loadCards, type CreditCardView } from "@/lib/cards";
import { Meter } from "@/app/charts";
import { TiltCard } from "@/app/tilt-card";
import { HeroCard } from "@/app/screen-ui";
import { todayRome } from "@/lib/history";
import { dueLabel } from "@/lib/screen-view";

export const dynamic = "force-dynamic";

const eur = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" }).format(n);
const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("it-IT", { day: "numeric", month: "long", timeZone: "UTC" });
const it = (n: number | null) => (n !== null ? String(n).replace(".", ",") : undefined);

export default async function CardsPage({ searchParams }: PageProps<"/carte">) {
  const sp = await searchParams;
  const error = typeof sp.error === "string" ? sp.error : null;
  const editId = typeof sp.edit === "string" ? sp.edit : null;
  const today = todayRome();

  let cards: CreditCardView[] = [];
  let loadError: string | null = null;
  try {
    cards = await loadCards();
  } catch (e) {
    loadError = e instanceof Error ? e.message : String(e);
  }
  const total = cards.reduce((s, c) => s + c.balance, 0);
  const editing = editId ? cards.find((c) => c.id === editId) ?? null : null;
  const next = cards.filter((c) => c.nextCharge && c.balance > 0).sort((a, b) => a.nextCharge!.localeCompare(b.nextCharge!))[0] ?? null;

  return (
    <main className="container">
      <Nav current="/carte" />
      <h1 className="page-title">Carte di credito</h1>

      {error && <div className="notice error">{error}</div>}
      {loadError && <div className="notice error">{loadError}</div>}

      {cards.length > 0 ? (
        <HeroCard
          label="Da addebitare sui conti"
          value={eur(-total)}
          stamp={`${cards.length} ${cards.length === 1 ? "carta" : "carte"}`}
          chips={
            next && (
              <span className="chip">
                Prossimo addebito <span className="hero-alt-value">{eur(next.balance)}</span> {next.name}, {dueLabel(today, next.nextCharge!)}
              </span>
            )
          }
        />
      ) : (
        !loadError && <div className="card empty"><p>Nessuna carta. Aggiungi la prima qui sotto.</p></div>
      )}

      {cards.length > 0 && (
        <div className="cards-grid">
          {cards.map((c, i) => (
            <section key={c.id} className="card card-item" aria-label={c.name}>
              <TiltCard className={`pay-card v${(i % 3) + 1}`}>
                <div className="pay-card-top">
                  <span className="pay-card-name">{c.name}</span>
                  <span className="pay-card-chip" aria-hidden />
                </div>
                <span className="pay-card-num">{c.last4 ? `•••• ${c.last4}` : "•••• ••••"}</span>
                <div className="pay-card-figs">
                  <span>
                    <small>Speso</small>
                    <strong>{eur(c.balance)}</strong>
                  </span>
                  {c.available !== null && (
                    <span className="avail">
                      <small>Disponibile</small>
                      <strong>{eur(c.available)}</strong>
                    </span>
                  )}
                </div>
              </TiltCard>

              <div className="card-facts">
                {c.limit !== null && <Meter used={c.balance} limit={c.limit} label={`Plafond usato di ${c.name}`} />}
                {c.nextCharge ? (
                  <span>
                    Addebito il {day(c.nextCharge)} · <strong style={{ color: "var(--text)", fontWeight: 500 }}>{dueLabel(today, c.nextCharge)}</strong>
                  </span>
                ) : (
                  <span>Giorno di addebito non indicato</span>
                )}
              </div>

              {/* Solo lo speso cambia: gli altri campi tornano al server come sono salvati */}
              <form className="inline-form" method="post" action="/api/cards">
                <input type="hidden" name="id" value={c.id} />
                <input type="hidden" name="name" value={c.name} />
                <input type="hidden" name="last4" value={c.last4 ?? ""} />
                <input type="hidden" name="limit" value={it(c.limit) ?? ""} />
                <input type="hidden" name="chargeDay" value={c.chargeDay ?? ""} />
                <label>
                  Speso
                  <input name="balance" required inputMode="decimal" defaultValue={c.balance.toFixed(2).replace(".", ",")} aria-label={`Speso da addebitare su ${c.name}, in euro`} />
                </label>
                <button className="btn" type="submit">Aggiorna</button>
              </form>

              <div className="row-actions" style={{ justifyContent: "flex-start" }}>
                <Link className="btn btn-ghost" href={`/carte?edit=${c.id}#modulo`}>Modifica</Link>
                <form method="post" action="/api/cards">
                  <input type="hidden" name="action" value="delete" />
                  <input type="hidden" name="id" value={c.id} />
                  <button className="btn btn-ghost danger" type="submit">Elimina</button>
                </form>
              </div>
            </section>
          ))}
        </div>
      )}

      <AddFold title={editing ? `Modifica ${editing.name}` : "Aggiungi carta"} open={!!editing || cards.length === 0}>
        <form key={editing?.id ?? "new"} className="form-grid" method="post" action="/api/cards">
          <p className="form-hint">
            L’importo speso viene sottratto dal totale fino all’addebito. Aggiornalo dall’app della banca e azzeralo dopo
            l’addebito sul conto. Non inserire mai il numero completo, il CVV o la scadenza.
          </p>
          {editing && <input type="hidden" name="id" value={editing.id} />}
          <label>
            Nome
            <input name="name" required placeholder="es. Amex Oro" defaultValue={editing?.name} />
          </label>
          <label>
            Ultime 4 cifre (facoltativo)
            <input name="last4" inputMode="numeric" maxLength={4} pattern="\d{4}" placeholder="es. 1234" autoComplete="off" defaultValue={editing?.last4 ?? undefined} />
          </label>
          <label>
            Speso da addebitare in €
            <input name="balance" required inputMode="decimal" placeholder="es. 432,10" defaultValue={it(editing?.balance ?? null)} />
          </label>
          <label>
            Plafond mensile in € (facoltativo)
            <input name="limit" inputMode="decimal" placeholder="es. 3.000" defaultValue={it(editing?.limit ?? null)} />
          </label>
          <label>
            Giorno di addebito (facoltativo)
            <input name="chargeDay" inputMode="numeric" placeholder="es. 15" defaultValue={editing?.chargeDay ?? undefined} />
          </label>
          <button className="btn btn-primary" type="submit">Salva</button>
          {editing && <Link className="btn btn-ghost" href="/carte">Annulla</Link>}
        </form>
      </AddFold>
    </main>
  );
}
