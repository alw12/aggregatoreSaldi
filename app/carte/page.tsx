import Link from "next/link";
import { AddFold } from "@/app/add-fold";
import { CountUp } from "@/app/count-up";
import { Nav } from "@/app/nav";
import type { CreditCardView } from "@/lib/cards";
import { Meter } from "@/app/charts";
import { PayCard } from "@/app/pay-card";
import { HeroCard } from "@/app/screen-ui";
import { todayRome } from "@/lib/history";
import { dueLabel } from "@/lib/screen-view";
import { bankOf, type CardEntry } from "@/lib/card-list";
import { loadCardsData } from "./cards-data";
import { BalanceForm } from "./balance-form";

export const dynamic = "force-dynamic";

const eur = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" }).format(n);
const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("it-IT", { day: "numeric", month: "long", timeZone: "UTC" });
const month = (ym: string) => new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("it-IT", { month: "long", timeZone: "UTC" });
const it = (n: number | null) => (n !== null ? String(n).replace(".", ",") : undefined);

/** Tutte le carte, di credito e di debito: quanto ci hai speso e cosa resta da addebitare. Toccandone una si apre il suo dettaglio. */
export default async function CardsPage({ searchParams }: PageProps<"/carte">) {
  const sp = await searchParams;
  const error = typeof sp.error === "string" ? sp.error : null;
  const editId = typeof sp.edit === "string" ? sp.edit : null;
  const adding = sp.aggiungi === "1";
  const today = todayRome();
  const { cards, unnumbered, accounts, now, prev, hasBanks, error: loadError } = await loadCardsData();

  const credit = cards.filter((c) => c.credit);
  const debit = cards.filter((c) => !c.credit);
  const editing = editId ? (credit.find((c) => c.credit!.id === editId)?.credit ?? null) : null;
  const owed = credit.reduce((t, c) => t + c.credit!.balance, 0);
  const next = credit.map((c) => c.credit!).filter((c) => c.nextCharge && c.balance > 0).sort((a, b) => a.nextCharge!.localeCompare(b.nextCharge!))[0] ?? null;
  const spends = [...cards.flatMap((c) => (c.spend ? [c.spend] : [])), ...unnumbered];
  const total = spends.reduce((t, s) => t + s.current, 0);
  const before = spends.reduce((t, s) => t + s.previous, 0);
  const cash = spends.reduce((t, s) => t + s.cash, 0);
  const nothing = cards.length === 0 && unnumbered.length === 0;

  return (
    <main className="container">
      <Nav current="/carte" />
      <h1 className="page-title">Carte</h1>
      <p className="page-lead">
        Quanto spendi con ogni carta e quanto deve ancora uscire dal conto. Tocca una carta per i mesi, i negozi e le impostazioni.
      </p>

      {error && <div className="notice error">{error}</div>}
      {loadError && <div className="notice error">{loadError}</div>}

      {nothing && !loadError && (
        <div className="card empty">
          <p>
            {hasBanks
              ? "Nei movimenti non c’è ancora un pagamento con il numero della carta. Quando la banca lo scrive (es. «carta ****1234»), la carta compare qui da sola. Puoi anche aggiungerla tu qui sotto."
              : "Nessuna carta. Collega una banca per vedere quanto spendi con ognuna, o aggiungi la prima qui sotto."}
          </p>
          {!hasBanks && <Link className="btn btn-primary" href="/connect">Collega una banca</Link>}
        </div>
      )}

      {!nothing && (
        <HeroCard
          label={spends.length ? `Speso con le carte a ${month(now)}` : "Da addebitare sui conti"}
          value={<CountUp value={spends.length ? total : -owed} good={spends.length ? "down" : "up"} />}
          stamp={`${cards.length} ${cards.length === 1 ? "carta" : "carte"}`}
          chips={
            <>
              {spends.length > 0 && (
                <span className="chip">
                  {month(prev)} <span className="hero-alt-value">{eur(before)}</span>
                </span>
              )}
              {spends.length > 0 && credit.length > 0 && (
                <span className="chip">
                  Da addebitare <span className="hero-alt-value">{eur(owed)}</span>
                </span>
              )}
              {next && (
                <span className="chip">
                  Prossimo addebito <span className="hero-alt-value">{eur(next.balance)}</span> {next.name}, {dueLabel(today, next.nextCharge!)}
                </span>
              )}
              {cash > 0 && (
                <span className="chip">
                  Prelievi <span className="hero-alt-value">{eur(cash)}</span>
                </span>
              )}
            </>
          }
        />
      )}

      {credit.length > 0 && (
        <>
          <h2 className="section-head" id="carte-credito">Di credito</h2>
          <div className="cards-grid">
            {credit.map((c) => <CreditItem key={c.slug} c={c} card={c.credit!} today={today} now={now} />)}
          </div>
        </>
      )}

      {debit.length > 0 && (
        <>
          <h2 className="section-head">Di debito e prepagate</h2>
          <div className="cards-grid">
            {debit.map((c) => (
              <section key={c.slug} className={`card card-item${c.spend ? "" : " cs-new"}`} id={`carta-${c.last4}`} aria-label={c.named ? c.name : `${c.name}, carta •••• ${c.last4}`}>
                <PayCard id={c.slug} href={`/carte/${c.slug}`} hint="mesi, negozi e impostazioni" i={c.i} name={c.name} last4={c.last4} label={`Speso a ${month(now)}`} amount={eur(c.spend?.current ?? 0)} />
                <div className="card-facts">
                  {c.spend ? (
                    <>
                      <span>{c.spend.count} {c.spend.count === 1 ? "pagamento" : "pagamenti"} · a {month(prev)} <span className="amount">{eur(c.spend.previous)}</span></span>
                      <span>{c.linkedTo ? "Collegata a" : "Addebita su"} {bankOf(c.spend.account)} · ultimo uso il {day(c.spend.last)}</span>
                    </>
                  ) : (
                    <span>{c.linkedTo ? `Collegata a ${bankOf(c.linkedTo)}` : "Aggiunta da te"} · in attesa del primo pagamento</span>
                  )}
                </div>
              </section>
            ))}
          </div>
        </>
      )}

      {unnumbered.length > 0 && (
            <section className="card cs-other" aria-label="Pagamenti con carta senza numero">
              <h2 className="slip-title">Pagamenti con carta senza numero</h2>
              <p className="slip-sub">La banca dice che sono pagamenti con carta, ma non quale. Li vedi divisi per conto.</p>
              <dl className="slip-rows">
            {unnumbered.map((s) => (
                  <div key={s.key}>
                    <dt>
                      {s.account}
                      <small>
                        {s.count} {s.count === 1 ? "pagamento" : "pagamenti"} a {month(now)} · {month(prev)} {eur(s.previous)}
                      </small>
                    </dt>
                    <dd>{eur(s.current)}</dd>
                  </div>
                ))}
              </dl>
            </section>
          )}

      {editing ? (
        <AddFold title={`Modifica ${editing.name}`} open>
          <form key={editing.id} className="form-grid" method="post" action="/api/cards">
            <CreditHint />
          <input type="hidden" name="id" value={editing.id} />
          <label>
            Nome
            <input name="name" required placeholder="es. Amex Oro" defaultValue={editing.name} />
          </label>
          <label>
            Ultime 4 cifre (facoltativo)
            <input name="last4" inputMode="numeric" maxLength={4} pattern="\d{4}" placeholder="es. 1234" autoComplete="off" defaultValue={editing.last4 ?? undefined} />
          </label>
          <label>
            Speso da addebitare in €
            <input name="balance" required inputMode="decimal" placeholder="es. 432,10" defaultValue={it(editing.balance)} />
          </label>
          <label>
            Plafond mensile in € (facoltativo)
            <input name="limit" inputMode="decimal" placeholder="es. 3.000" defaultValue={it(editing.limit)} />
          </label>
          <label>
            Giorno di addebito (facoltativo)
            <input name="chargeDay" inputMode="numeric" placeholder="es. 15" defaultValue={editing.chargeDay ?? undefined} />
          </label>
          <button className="btn btn-primary" type="submit">Salva</button>
          <Link className="btn btn-ghost" href="/carte">Annulla</Link>
          </form>
        </AddFold>
      ) : (
        <AddCard open={!!error || adding || nothing} accounts={accounts} />
      )}

      {spends.length > 0 && (
        <p className="chart-note">
            Contano gli acquisti meno i rimborsi arrivati sulla stessa carta; i prelievi stanno a parte. Restano fuori gli
            addebiti delle carte di credito, i giroconti e i movimenti che hai segnato “Non contare”. Il mese è quello dei tuoi
            conti, come in Movimenti e Budget.
        </p>
      )}
    </main>
  );
}

const CreditHint = () => (
  <p className="form-hint">
    L’importo speso viene sottratto dal totale fino all’addebito. Aggiornalo dall’app della banca e azzeralo dopo l’addebito sul conto. Non inserire
    mai il numero completo, il CVV o la scadenza.
  </p>
);

/** Una carta di credito: speso da addebitare, plafond, prossimo addebito e l'aggiornamento al volo. */
function CreditItem({ c, card, today, now }: { c: CardEntry; card: CreditCardView; today: string; now: string }) {
  return (
    <section className="card card-item" id={`carta-${c.last4 ?? c.slug}`} aria-label={c.name}>
      <PayCard
        id={c.slug}
        href={`/carte/${c.slug}`}
        hint="mesi, negozi e impostazioni"
        i={c.i}
        name={c.name}
        last4={c.last4}
        label="Speso da addebitare"
        amount={eur(card.balance)}
        available={card.available !== null ? eur(card.available) : null}
      />
      <div className="card-facts">
        {card.limit !== null && <Meter used={card.balance} limit={card.limit} label={`Plafond usato di ${c.name}`} />}
        {card.nextCharge ? (
          <span>
            Addebito il {day(card.nextCharge)} · <strong style={{ color: "var(--text)", fontWeight: 500 }}>{dueLabel(today, card.nextCharge)}</strong>
          </span>
        ) : (
          <span>Giorno di addebito non indicato</span>
        )}
        {c.spend && <span>Pagamenti a {month(now)} <span className="amount">{eur(c.spend.current)}</span></span>}
      </div>
      <BalanceForm card={card} />
      <div className="row-actions" style={{ justifyContent: "flex-start" }}>
        <Link className="btn btn-ghost" href={`/carte?edit=${card.id}#modulo`}>Modifica</Link>
        <form method="post" action="/api/cards">
          <input type="hidden" name="action" value="delete" />
          <input type="hidden" name="id" value={card.id} />
          <button className="btn btn-ghost danger" type="submit">Elimina</button>
        </form>
      </div>
    </section>
  );
}

/** Una carta nuova: di debito o prepagata (lo speso si legge dai movimenti) oppure di credito (lo scrivi tu). */
function AddCard({ open, accounts }: { open: boolean; accounts: string[] }) {
  return (
    <AddFold title="Aggiungi una carta" open={open}>
      <form className="form-grid card-form" method="post" action="/api/cards">
        <input type="hidden" name="action" value="add" />
        <fieldset className="cat-pick cs-kind">
          <legend className="sr-only">Tipo di carta</legend>
          <label className="cat-opt">
            <input type="radio" name="kind" value="debit" defaultChecked />
            <span>
              Di debito o prepagata
              <small>i pagamenti escono subito dal conto</small>
            </span>
          </label>
          <label className="cat-opt">
            <input type="radio" name="kind" value="credit" />
            <span>
              Di credito
              <small>paghi una volta al mese con l’estratto conto</small>
            </span>
          </label>
        </fieldset>
        <p className="form-hint only-debit">Saldi salva solo il nome e le ultime 4 cifre, mai il numero intero. Lo speso lo legge dai movimenti del conto.</p>
        <div className="only-credit"><CreditHint /></div>
        <div className="cs-add-row">
          <label>
            Nome
            <input name="name" required maxLength={40} placeholder="es. Bancomat Intesa, Amex Oro" />
          </label>
          <label>
            <span>Ultime 4 cifre<span className="only-credit-inline"> (facoltative)</span></span>
            <input name="last4" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} placeholder="1234" autoComplete="off" />
          </label>
        </div>
        <div className="only-credit">
          <label>
            Speso da addebitare in € (vuoto = 0)
            <input name="balance" inputMode="decimal" placeholder="es. 432,10" />
          </label>
          <label>
            Plafond mensile in € (facoltativo)
            <input name="limit" inputMode="decimal" placeholder="es. 3.000" />
          </label>
          <label>
            Giorno di addebito (facoltativo)
            <input name="chargeDay" inputMode="numeric" placeholder="es. 15" />
          </label>
        </div>
        {accounts.length > 0 && (
          <label className="only-debit">
            Paga dal conto (facoltativo)
            <select name="account" defaultValue="">
              <option value="">Lo riconosce Saldi dalle cifre</option>
              {accounts.map((a) => (
                <option key={a} value={a}>{a}</option>
              ))}
            </select>
            <span className="form-note">
              Sceglilo se la banca non scrive le cifre della carta nei pagamenti (es. Revolut): i pagamenti di quel conto senza
              numero andranno a questa carta.
            </span>
          </label>
        )}
        <button className="btn btn-primary" type="submit">Aggiungi la carta</button>
      </form>
    </AddFold>
  );
}
