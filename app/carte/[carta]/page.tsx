import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { Meter } from "@/app/charts";
import { Nav } from "@/app/nav";
import { PayCard } from "@/app/pay-card";
import { bankOf, findCard, type CardEntry } from "@/lib/card-list";
import type { CardBills, CardSpend } from "@/lib/card-spend";
import { todayRome } from "@/lib/history";
import { dueLabel } from "@/lib/screen-view";
import { loadCardsData } from "../cards-data";
import { BalanceForm } from "../balance-form";
import { MonthBars } from "./month-bars";

export const dynamic = "force-dynamic";

const eur = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" }).format(n);
const month = (ym: string) => new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("it-IT", { month: "long", timeZone: "UTC" });
const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("it-IT", { day: "numeric", month: "long", timeZone: "UTC" });

/** Una carta sola: quanto ci spendi mese per mese e dove, lo speso da addebitare se è di credito, nome e conto collegato. */
export default async function CardPage({ params, searchParams }: PageProps<"/carte/[carta]">) {
  const [{ carta }, sp] = await Promise.all([params, searchParams]);
  const error = typeof sp.error === "string" ? sp.error : null;
  const data = await loadCardsData();
  const c = findCard(data.cards, decodeURIComponent(carta));
  // Con le banche che non rispondono una carta di debito può mancare: si dice perché, invece di "non trovata"
  if (!c && !data.error) notFound();
  const today = todayRome();

  return (
    <main className="container">
      <Nav current={`/carte/${carta}`} />
      <p className="back-link"><Link href="/carte" transitionTypes={["nav-back"]}>← Tutte le carte</Link></p>
      <h1 className="page-title">{c?.name ?? "Carta"}</h1>

      {error && <div className="notice error">{error}</div>}
      {data.error && <div className="notice error">{data.error}</div>}

      {c && (
        <section className={`card cs-card${!c.spend && !c.credit ? " cs-new" : ""}${c.spend || c.bills?.last ? "" : " cs-wait"}`} aria-label={c.name}>
          <div className="cs-visual">
            <PayCard
              id={c.slug}
              href="/carte"
              hint="torna a tutte le carte"
              i={c.i}
              name={c.name}
              last4={c.last4}
              label={c.credit ? "Speso da addebitare" : `Speso a ${month(data.now)}`}
              amount={eur(c.credit ? c.credit.balance : (c.spend?.current ?? 0))}
              available={c.credit && c.credit.available !== null ? eur(c.credit.available) : null}
            />
            <p className="cs-where">
              {c.credit
                ? `Carta di credito · speso aggiornato il ${day(c.credit.updatedAt.slice(0, 10))}`
                : c.spend
                  ? `${c.linkedTo ? "Collegata a" : "Addebita su"} ${bankOf(c.spend.account)} · ultimo uso il ${day(c.spend.last)}`
                  : `${c.linkedTo ? `Collegata a ${bankOf(c.linkedTo)}` : "Aggiunta da te"} · ancora nessun pagamento`}
            </p>
            {c.credit && (
              <div className="card-facts">
                {c.credit.limit !== null && <Meter used={c.credit.balance} limit={c.credit.limit} label={`Plafond usato di ${c.name}`} />}
                <span>{c.credit.nextCharge ? `Addebito il ${day(c.credit.nextCharge)} · ${dueLabel(today, c.credit.nextCharge)}` : "Giorno di addebito non indicato"}</span>
              </div>
            )}
            {c.credit && <BalanceForm card={c.credit} back />}
          </div>

          <div className="cs-body">
            {c.spend ? (
              <SpendBody s={c.spend} name={c.name} />
            ) : c.bills?.last ? (
              <BillsBody b={c.bills} last={c.bills.last} name={c.name} />
            ) : c.credit ? (
              <Waiting title="In attesa del primo addebito">
                Negli ultimi {data.span} mesi nei movimenti non c’è un addebito che porti il nome di questa carta. Arriva una volta al mese, con
                l’estratto conto. Se la banca lo chiama in un altro modo, dai alla carta un nome che compare nella causale (es. «Amex» per American
                Express).
              </Waiting>
            ) : c.linkedTo ? (
              <Waiting title="In attesa del primo pagamento">
                Negli ultimi {data.span} mesi su {c.linkedTo} non c’è un pagamento da contare. Appena ne arriva uno, qui compaiono lo speso, le colonne
                dei mesi e dove l’hai usata.
              </Waiting>
            ) : (
              <Waiting title="In attesa del primo pagamento">
                Negli ultimi {data.span} mesi nessun pagamento porta le cifre «****{c.last4}». Appena la banca le scrive, qui compaiono lo speso, le
                colonne dei mesi e dove l’hai usata. Se la banca non le scrive mai (succede con Revolut e altre app),{" "}
                <strong>collega la carta al suo conto</strong>: i pagamenti di quel conto andranno a lei.
                {data.unnumbered.length > 0 && " Finché non lo fai, i pagamenti senza numero restano in «Pagamenti con carta senza numero»."}
              </Waiting>
            )}
            {c.credit && !c.spend && (
              <p className="cs-extra">
                Gli acquisti con una carta di credito non passano dal conto: Saldi vede l’addebito dell’estratto conto, il mese in cui arriva.
              </p>
            )}
            <Actions c={c} accounts={data.accounts} />
          </div>
        </section>
      )}
    </main>
  );
}

const Waiting = ({ title, children }: { title: string; children: ReactNode }) => (
  <div>
    <h2 className="slip-title">{title}</h2>
    <p className="slip-sub">{children}</p>
  </div>
);

/** Movimenti, nome, conto collegato e, per una carta di credito, modifica ed eliminazione. */
function Actions({ c, accounts }: { c: CardEntry; accounts: string[] }) {
  // Il nome delle ultime 4 cifre vale per le carte viste nei pagamenti o aggiunte; quello di una carta di credito si cambia da Modifica
  const label = c.last4 && (c.spend || !c.credit);
  const linkable = c.last4 && !c.credit && (c.linkedTo || !c.spend);
  return (
    <div className="cs-actions">
      {c.spend && <Link className="btn" href={`/movimenti?carta=${c.last4}`}>Vedi i movimenti</Link>}
      {c.credit && <Link className="btn" href={`/carte?edit=${c.credit.id}#modulo`}>Modifica</Link>}
      {label && (
        <details className="cs-name">
          <summary className="link-btn">{c.named ? "Cambia nome" : "Dai un nome"}</summary>
          <form method="post" action="/api/cards" className="slip-link-row">
            <input type="hidden" name="action" value="label" />
            <input type="hidden" name="last4" value={c.last4!} />
            <input name="label" required={!c.spend} maxLength={40} defaultValue={c.named ? c.name : ""} placeholder="es. Bancomat Intesa" aria-label={`Nome della carta •••• ${c.last4}`} />
            <button className="btn" type="submit">Salva</button>
          </form>
        </details>
      )}
      {(linkable || (c.credit && c.linkedTo)) && <AccountPick last4={c.last4!} current={c.linkedTo} accounts={accounts} />}
      {(linkable || (c.credit && c.linkedTo)) && <RemoveCard last4={c.last4!} link={!!c.credit} />}
      {c.credit && (
        <form method="post" action="/api/cards">
          <input type="hidden" name="action" value="delete" />
          <input type="hidden" name="id" value={c.credit.id} />
          <button className="link-btn cs-remove" type="submit">Elimina la carta</button>
        </form>
      )}
    </div>
  );
}

/** I pagamenti con le cifre della carta: le cifre del mese, le colonne e dove hai speso di più. */
function SpendBody({ s, name }: { s: CardSpend; name: string }) {
  const now = s.months.at(-1)!.key;
  const prev = s.months.at(-2)!.key;
  return (
    <>
        <dl className="slip-stats">
          <div>
            <dt>{month(prev)}</dt>
            <dd>{eur(s.previous)}</dd>
            <span>il mese intero</span>
          </div>
          <div>
            <dt>Media al mese</dt>
            <dd>{s.average !== null ? eur(s.average) : "–"}</dd>
            <span>{s.average !== null ? "sui mesi interi" : "serve un mese intero"}</span>
          </div>
          <div>
            <dt>Pagamenti</dt>
            <dd>{s.count}</dd>
            <span>{s.online > 0 ? `di cui online ${eur(s.online)}` : `a ${month(now)}`}</span>
          </div>
        </dl>

        <MonthBars months={s.months} label={`Speso con ${name} mese per mese`} />

        {s.top.length > 0 && (
          <div className="cs-top">
            <h2 className="cs-top-title">Dove a {month(now)}</h2>
            <dl className="slip-rows">
              {s.top.map((t) => (
                <div key={t.name}>
                  <dt>
                    {t.name}
                    {t.count > 1 && <small>{t.count} volte</small>}
                  </dt>
                  <dd>{eur(t.amount)}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}
        {(s.refunds > 0 || s.cash > 0) && (
          <p className="cs-extra">
            {s.refunds > 0 && <>Rimborsi <strong>{eur(s.refunds)}</strong>, già tolti dallo speso. </>}
            {s.cash > 0 && <>Prelievi <strong>{eur(s.cash)}</strong>, non contati come spese.</>}
          </p>
        )}
    </>
  );
}

/** Gli addebiti dell'estratto conto, mese per mese. */
function BillsBody({ b, last, name }: { b: CardBills; last: NonNullable<CardBills["last"]>; name: string }) {
  const now = b.months.at(-1)!.key;
  const prev = b.months.at(-2)!.key;
  return (
    <>
        <dl className="slip-stats">
          <div>
            <dt>Addebitato a {month(now)}</dt>
            <dd>{eur(b.months.at(-1)!.spent)}</dd>
            <span>{b.months.at(-1)!.spent > 0 ? "estratto conto del mese" : "non ancora"}</span>
          </div>
          <div>
            <dt>{month(prev)}</dt>
            <dd>{eur(b.months.at(-2)!.spent)}</dd>
            <span>addebito del mese</span>
          </div>
          <div>
            <dt>Media al mese</dt>
            <dd>{b.average !== null ? eur(b.average) : "–"}</dd>
            <span>{`ultimo il ${day(last.date)}`}</span>
          </div>
        </dl>
        <MonthBars months={b.months} label={`Addebiti di ${name} mese per mese`} />
    </>
  );
}

/** Il conto da cui paga la carta, quando la banca non ne scrive le cifre: i pagamenti di quel conto senza numero vanno a lei. */
function AccountPick({ last4, current, accounts }: { last4: string; current: string | null; accounts: string[] }) {
  return (
    <details className="cs-name" open={false}>
      <summary className="link-btn">{current ? "Cambia conto" : "Collega a un conto"}</summary>
      <form method="post" action="/api/cards" className="slip-link-row">
        <input type="hidden" name="action" value="account" />
        <input type="hidden" name="last4" value={last4} />
        <select name="account" defaultValue={current ?? ""} aria-label={`Conto da cui paga la carta •••• ${last4}`}>
          <option value="">Nessuno: la banca scrive le cifre</option>
          {accounts.map((a) => (
            <option key={a} value={a}>{a}</option>
          ))}
        </select>
        <button className="btn" type="submit">Salva</button>
      </form>
    </details>
  );
}

/** Togli una carta aggiunta da te: si dimenticano il nome e il conto collegato, i movimenti restano. */
function RemoveCard({ last4, link }: { last4: string; link: boolean }) {
  return (
    <form method="post" action="/api/cards">
      <input type="hidden" name="action" value="label" />
      <input type="hidden" name="last4" value={last4} />
      <input type="hidden" name="label" value="" />
      <button className="link-btn cs-remove" type="submit">{link ? "Scollega dal conto" : "Togli la carta"}</button>
    </form>
  );
}
