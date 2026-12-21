import Link from "next/link";
import { headers } from "next/headers";
import { Nav } from "@/app/nav";
import { HeroCard } from "@/app/screen-ui";
import { TiltCard } from "@/app/tilt-card";
import { psuHeadersFrom } from "@/lib/data";
import { hasStore, listSessions } from "@/lib/store";
import { loadMovements } from "@/lib/transactions";
import type { Movement } from "@/lib/flows";
import { todayRome } from "@/lib/history";
import { getBudget } from "@/lib/budget-store";
import { CALENDAR, periodCfg, type PeriodCfg } from "@/lib/period";
import { loadTagStore } from "@/lib/tag-store";
import { resolveTags } from "@/lib/tags";
import { reversals } from "@/lib/analysis";
import { listCards, type CreditCard } from "@/lib/cards";
import { linkedAccounts, listCardAccounts, listCardNames } from "@/lib/card-names";
import { addedCards, cardBills, cardSpending, type CardBills, type CardSpend } from "@/lib/card-spend";
import { AddFold } from "@/app/add-fold";
import { MonthBars } from "./month-bars";

export const dynamic = "force-dynamic";

const eur = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" }).format(n);
const month = (ym: string) => new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("it-IT", { month: "long", timeZone: "UTC" });
const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("it-IT", { day: "numeric", month: "long", timeZone: "UTC" });
const bankOf = (account: string) => account.split(",")[0].trim();

export default async function CardSpendPage({ searchParams }: PageProps<"/spese-carte">) {
  const sp = await searchParams;
  const error = typeof sp.error === "string" ? sp.error : null;
  const adding = sp.aggiungi === "1";
  const today = todayRome();

  let moves: Movement[] = [];
  let hasBanks = false;
  let p: PeriodCfg = CALENDAR;
  let manual: CreditCard[] = [];
  let names: Record<string, string> = {};
  let cardAccounts: Record<string, string> = {};
  let exclude = new Set<string>();
  let loadError: string | null = null;
  if (hasStore()) {
    try {
      const psu = psuHeadersFrom(await headers());
      const [sessions, budget, data, tagStore, cards, labels, links] = await Promise.all([
        listSessions(),
        getBudget().catch(() => null),
        listSessions().then((s) => (s.length ? loadMovements(psu) : null)),
        loadTagStore().catch(() => ({})),
        listCards().catch(() => []),
        listCardNames().catch(() => ({})),
        listCardAccounts().catch(() => ({})),
      ]);
      hasBanks = sessions.length > 0;
      p = periodCfg(budget);
      moves = data?.moves ?? [];
      manual = cards;
      names = labels;
      cardAccounts = links;
      // Stornati e segnati "Non contare" restano fuori, come nel resto dell'app
      exclude = new Set(reversals(moves, resolveTags(moves, tagStore)).keys());
    } catch (e) {
      loadError = e instanceof Error ? e.message : String(e);
    }
  }

  // Le carte collegate a un conto prendono i pagamenti di quel conto senza numero (es. Revolut)
  const spend = cardSpending(moves, { today, period: p, exclude, withoutNumber: true, linked: linkedAccounts(cardAccounts) });
  const accounts = [...new Set(moves.filter((m) => !m.manual).map((m) => m.account))].sort((a, b) => a.localeCompare(b, "it"));
  const numbered = spend.filter((c) => c.last4);
  const unnumbered = spend.filter((c) => !c.last4);
  // Le carte di credito inserite a mano che non si vedono nei pagamenti: si leggono dagli addebiti dell'estratto conto
  const credit = manual.filter((c) => !c.last4 || !numbered.some((s) => s.last4 === c.last4));
  const bills = cardBills(moves, credit, { today, period: p, exclude });
  const billOf = (id: string) => bills.find((b) => b.id === id)!;
  // Le carte che hai aggiunto tu e che non hanno ancora pagamenti
  const added = addedCards(names, numbered.map((s) => s.last4!), manual);
  const cards = numbered.length + added.length + credit.length;

  const nameOf = (s: CardSpend) =>
    (s.last4 && (names[s.last4] || manual.find((c) => c.last4 === s.last4)?.name)) || (s.last4 ? bankOf(s.account) : `Carta su ${bankOf(s.account)}`);
  const now = spend[0]?.months.at(-1)?.key ?? bills[0]?.months.at(-1)?.key ?? today.slice(0, 7);
  const total = numbered.reduce((s, c) => s + c.current, 0) + unnumbered.reduce((s, c) => s + c.current, 0);
  const before = numbered.reduce((s, c) => s + c.previous, 0) + unnumbered.reduce((s, c) => s + c.previous, 0);
  const cash = spend.reduce((s, c) => s + c.cash, 0);
  const nothing = spend.length === 0 && credit.length === 0 && added.length === 0;

  return (
    <main className="container">
      <Nav current="/spese-carte" />
      <h1 className="page-title">Spese per carta</h1>
      <p className="page-lead">
        Quanto spendi con ogni carta, mese per mese. Saldi riconosce la carta dalle ultime 4 cifre che la banca scrive nei
        pagamenti; le carte di credito dagli addebiti dell’estratto conto. Manca una carta?{" "}
        <Link href="/spese-carte?aggiungi=1#modulo">Aggiungila</Link>.
      </p>

      {error && <div className="notice error">{error}</div>}
      {loadError && <div className="notice error">{loadError}</div>}

      {nothing ? (
        !loadError && (
          <div className="card empty">
            <p>
              {hasBanks
                ? "Nei movimenti non c’è ancora un pagamento con il numero della carta. Quando la banca lo scrive (es. «carta ****1234»), la carta compare qui da sola. Puoi anche aggiungerla tu qui sotto."
                : "Collega una banca per vedere quanto spendi con ogni carta."}
            </p>
            {!hasBanks && (
              <div className="row-actions" style={{ justifyContent: "flex-start" }}>
                <Link className="btn btn-primary" href="/connect">Collega una banca</Link>
              </div>
            )}
          </div>
        )
      ) : (
        <>
          <HeroCard
            label={`Speso con le carte a ${month(now)}`}
            value={eur(total)}
            stamp={`${cards} ${cards === 1 ? "carta" : "carte"}`}
            chips={
              <>
                <span className="chip">
                  {month(spend[0]?.months.at(-2)?.key ?? now)} <span className="hero-alt-value">{eur(before)}</span>
                </span>
                {cash > 0 && (
                  <span className="chip">
                    Prelievi <span className="hero-alt-value">{eur(cash)}</span>
                  </span>
                )}
              </>
            }
          />

          {numbered.length + added.length > 0 && (
            <div className="cs-list">
              {numbered.map((s, i) => (
                <CardBlock key={s.key} s={s} i={i} name={nameOf(s)} named={!!(s.last4 && names[s.last4])} credit={manual.find((c) => c.last4 === s.last4) ?? null} linkedTo={(s.last4 && cardAccounts[s.last4]) || null} accounts={accounts} />
              ))}
              {added.map((a, i) => (
                <AddedBlock key={a.last4} last4={a.last4} name={a.name} i={numbered.length + i} now={now} spans={spend[0]?.months.length ?? 6} unnumbered={unnumbered.length > 0} linkedTo={cardAccounts[a.last4] ?? null} accounts={accounts} />
              ))}
            </div>
          )}

          {credit.length > 0 && (
            <>
              <h2 className="section-head" id="carte-credito">Carte di credito</h2>
              <p className="chart-note">
                I loro acquisti non passano dal conto: Saldi vede l’addebito dell’estratto conto, il mese in cui arriva. Lo speso
                del mese in corso lo scrivi tu in <Link href="/carte">Carte di credito</Link>.
              </p>
              <div className="cs-list">
                {credit.map((c, i) => (
                  <CreditBlock key={c.id} c={c} b={billOf(c.id)} i={numbered.length + i} />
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
                        {s.count} {s.count === 1 ? "pagamento" : "pagamenti"} a {month(now)} · {month(s.months.at(-2)!.key)} {eur(s.previous)}
                      </small>
                    </dt>
                    <dd>{eur(s.current)}</dd>
                  </div>
                ))}
              </dl>
            </section>
          )}

          <AddCard open={!!error || adding} accounts={accounts} />

          <p className="chart-note">
            Contano gli acquisti meno i rimborsi arrivati sulla stessa carta; i prelievi stanno a parte. Restano fuori gli
            addebiti delle carte di credito, i giroconti e i movimenti che hai segnato “Non contare”. Il mese è quello dei tuoi
            conti, come in Movimenti e Budget.
          </p>
        </>
      )}
      {nothing && !loadError && hasBanks && <AddCard open accounts={accounts} />}
    </main>
  );
}

/** Una carta vista nei pagamenti: la carta disegnata, le cifre del mese, le colonne e dove hai speso di più. */
function CardBlock({ s, i, name, named, credit, linkedTo, accounts }: { s: CardSpend; i: number; name: string; named: boolean; credit: CreditCard | null; linkedTo: string | null; accounts: string[] }) {
  const now = s.months.at(-1)!.key;
  const prev = s.months.at(-2)!.key;
  return (
    <section className="card cs-card" id={`carta-${s.last4}`} aria-label={named || credit ? name : `${name}, carta •••• ${s.last4}`}>
      <div className="cs-visual">
        <TiltCard className={`pay-card v${(i % 3) + 1}`}>
          <div className="pay-card-top">
            <span className="pay-card-name">{name}</span>
            <span className="pay-card-chip" aria-hidden />
          </div>
          <span className="pay-card-num">•••• {s.last4}</span>
          <div className="pay-card-figs">
            <span>
              <small>Speso a {month(now)}</small>
              <strong>{eur(s.current)}</strong>
            </span>
          </div>
        </TiltCard>
        <p className="cs-where">
          {credit ? "Carta di credito" : linkedTo ? "Collegata a" : "Addebita su"} {bankOf(s.account)} · ultimo uso il {day(s.last)}
        </p>
      </div>

      <div className="cs-body">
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
            <h3 className="cs-top-title">Dove a {month(now)}</h3>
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

        <div className="cs-actions">
          <Link className="btn" href={`/movimenti?carta=${s.last4}`}>Vedi i movimenti</Link>
          <details className="cs-name">
            <summary className="link-btn">{named ? "Cambia nome" : "Dai un nome"}</summary>
            <form method="post" action="/api/cards" className="slip-link-row">
              <input type="hidden" name="action" value="label" />
              <input type="hidden" name="last4" value={s.last4 ?? ""} />
              <input name="label" maxLength={40} defaultValue={named ? name : ""} placeholder="es. Bancomat Intesa" aria-label={`Nome della carta •••• ${s.last4}`} />
              <button className="btn" type="submit">Salva</button>
            </form>
          </details>
          {linkedTo && <AccountPick last4={s.last4!} current={linkedTo} accounts={accounts} />}
          {linkedTo && <RemoveCard last4={s.last4!} />}
        </div>
      </div>
    </section>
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

/** Una carta di credito inserita a mano: lo speso scritto da te e gli addebiti dell'estratto conto. */
function CreditBlock({ c, b, i }: { c: CreditCard; b: CardBills; i: number }) {
  const now = b.months.at(-1)!.key;
  const prev = b.months.at(-2)!.key;
  return (
    <section className={`card cs-card${b.last ? "" : " cs-wait"}`} aria-label={c.name}>
      <div className="cs-visual">
        <TiltCard className={`pay-card v${(i % 3) + 1}`}>
          <div className="pay-card-top">
            <span className="pay-card-name">{c.name}</span>
            <span className="pay-card-chip" aria-hidden />
          </div>
          <span className="pay-card-num">{c.last4 ? `•••• ${c.last4}` : "•••• ••••"}</span>
          <div className="pay-card-figs">
            <span>
              <small>Speso da addebitare</small>
              <strong>{eur(c.balance)}</strong>
            </span>
          </div>
        </TiltCard>
        <p className="cs-where">Aggiornato il {day(c.updatedAt.slice(0, 10))}</p>
      </div>
      {b.last ? (
      <div className="cs-body">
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
            <span>{b.last ? `ultimo il ${day(b.last.date)}` : "nessun addebito trovato"}</span>
          </div>
        </dl>
        <MonthBars months={b.months} label={`Addebiti di ${c.name} mese per mese`} />
        <div className="cs-actions">
          <Link className="btn" href="/carte">Aggiorna lo speso</Link>
        </div>
      </div>
      ) : (
        <div className="cs-body">
          <h3 className="slip-title">In attesa del primo addebito</h3>
          <p className="slip-sub">
            Negli ultimi {b.months.length} mesi nei movimenti non c’è un addebito che porti il nome di questa carta. Arriva una
            volta al mese, con l’estratto conto. Se la banca lo chiama in un altro modo, dai alla carta un nome che compare nella
            causale (es. «Amex» per American Express).
          </p>
          <div className="cs-actions">
            <Link className="btn" href="/carte">Aggiorna lo speso</Link>
          </div>
        </div>
      )}
    </section>
  );
}

/** Una carta che hai aggiunto tu e che nei movimenti non si vede ancora. */
function AddedBlock({ last4, name, i, now, spans, unnumbered, linkedTo, accounts }: { last4: string; name: string; i: number; now: string; spans: number; unnumbered: boolean; linkedTo: string | null; accounts: string[] }) {
  return (
    <section className="card cs-card cs-new" id={`carta-${last4}`} aria-label={`${name}, carta •••• ${last4}`}>
      <div className="cs-visual">
        <TiltCard className={`pay-card v${(i % 3) + 1}`}>
          <div className="pay-card-top">
            <span className="pay-card-name">{name}</span>
            <span className="pay-card-chip" aria-hidden />
          </div>
          <span className="pay-card-num">•••• {last4}</span>
          <div className="pay-card-figs">
            <span>
              <small>Speso a {month(now)}</small>
              <strong>{eur(0)}</strong>
            </span>
          </div>
        </TiltCard>
        <p className="cs-where">{linkedTo ? `Collegata a ${bankOf(linkedTo)}` : "Aggiunta da te"} · ancora nessun pagamento</p>
      </div>
      <div className="cs-body">
        <h3 className="slip-title">In attesa del primo pagamento</h3>
        {linkedTo ? (
          <p className="slip-sub">
            Negli ultimi {spans} mesi su {linkedTo} non c’è un pagamento da contare. Appena ne arriva uno, qui compaiono lo speso, le
            colonne dei mesi e dove l’hai usata.
          </p>
        ) : (
          <p className="slip-sub">
            Negli ultimi {spans} mesi nessun pagamento porta le cifre «****{last4}». Appena la banca le scrive, qui compaiono lo
            speso, le colonne dei mesi e dove l’hai usata. Se la banca non le scrive mai (succede con Revolut e altre app),{" "}
            <strong>collega la carta al suo conto</strong>: i pagamenti di quel conto andranno a lei.
            {unnumbered && " Finché non lo fai, i pagamenti senza numero restano in «Pagamenti con carta senza numero»."}
          </p>
        )}
        <div className="cs-actions">
          <details className="cs-name">
            <summary className="link-btn">Cambia nome</summary>
            <form method="post" action="/api/cards" className="slip-link-row">
              <input type="hidden" name="action" value="label" />
              <input type="hidden" name="last4" value={last4} />
              <input name="label" required maxLength={40} defaultValue={name} aria-label={`Nome della carta •••• ${last4}`} />
              <button className="btn" type="submit">Salva</button>
            </form>
          </details>
          <AccountPick last4={last4} current={linkedTo} accounts={accounts} />
          <RemoveCard last4={last4} />
        </div>
      </div>
    </section>
  );
}

/** Il modulo per aggiungere una carta: di debito o prepagata (si legge dai movimenti) oppure di credito. */
function AddCard({ open, accounts }: { open: boolean; accounts: string[] }) {
  return (
    <AddFold title="Aggiungi una carta" open={open}>
      <form className="form-grid" method="post" action="/api/cards">
        <input type="hidden" name="action" value="add" />
        <p className="form-hint">
          Saldi salva solo il nome e le ultime 4 cifre, mai il numero intero. Lo speso lo legge dai movimenti del conto.
        </p>
        <div className="cs-add-row">
          <label>
            Nome
            <input name="name" required maxLength={40} placeholder="es. Bancomat Intesa" />
          </label>
          <label>
            Ultime 4 cifre
            <input name="last4" required inputMode="numeric" pattern="[0-9]{4}" maxLength={4} placeholder="1234" autoComplete="off" />
          </label>
        </div>
        {accounts.length > 0 && (
          <label>
            Paga dal conto (facoltativo)
            <select name="account" defaultValue="">
              <option value="">Lo riconosce Saldi dalle cifre</option>
              {accounts.map((a) => (
                <option key={a} value={a}>{a}</option>
              ))}
            </select>
            <span className="form-note">
              Sceglilo se la banca non scrive le cifre della carta nei pagamenti (es. Revolut): i pagamenti di quel conto senza
              numero andranno a questa carta. Solo per le carte di debito.
            </span>
          </label>
        )}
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
        <button className="btn btn-primary" type="submit">Aggiungi la carta</button>
      </form>
    </AddFold>
  );
}

/** Togli una carta aggiunta da te: si dimenticano il nome e il conto collegato, i movimenti restano. */
function RemoveCard({ last4 }: { last4: string }) {
  return (
    <form method="post" action="/api/cards">
      <input type="hidden" name="action" value="label" />
      <input type="hidden" name="last4" value={last4} />
      <input type="hidden" name="label" value="" />
      <button className="link-btn cs-remove" type="submit">Togli la carta</button>
    </form>
  );
}
