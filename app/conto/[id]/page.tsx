import Link from "next/link";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { AddFold } from "@/app/add-fold";
import { AutoRefresh } from "@/app/auto-refresh";
import { TxAvatar, avatarColor } from "@/app/avatar";
import { CountUp } from "@/app/count-up";
import { Delta } from "@/app/delta";
import { Nav } from "@/app/nav";
import { TrendChart } from "@/app/trend-chart";
import { accountHref, accountIdOf, accountSeries, seriesChange, transferText } from "@/lib/accounts";
import { CATEGORIES, catOptsOf, categorize } from "@/lib/categories";
import { psuHeadersFrom } from "@/lib/data";
import { loadForecast, loadTransfers, thresholdOf } from "@/lib/forecast-store";
import { todayRome } from "@/lib/history";
import { loadOverview } from "@/lib/overview";
import { displayParty } from "@/lib/party";
import { periodOf } from "@/lib/period";
import { loadMovements } from "@/lib/transactions";
import { overviewPeriod } from "@/lib/pay-period";

export const dynamic = "force-dynamic";

const fmt = (n: number, currency = "EUR") => new Intl.NumberFormat("it-IT", { style: "currency", currency, useGrouping: "always" }).format(n);
const signed = (n: number, currency = "EUR") => `${n > 0 ? "+" : n < 0 ? "−" : ""}${fmt(Math.abs(n), currency)}`;
const when = (iso: string) =>
  new Intl.DateTimeFormat("it-IT", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Rome" }).format(new Date(iso));
const dayShort = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("it-IT", { day: "numeric", month: "short", timeZone: "UTC" });
const maskIban = (iban?: string) => (iban ? `${iban.slice(0, 4)} •••• ${iban.slice(-4)}` : null);
const input = (n: number | null) => (n === null ? undefined : String(Math.round(n * 100) / 100).replace(".", ","));

const LAST = 8;

/** Un conto solo: saldo, andamento, cosa è entrato e uscito nel mese, come finirà e gli ultimi movimenti. */
export default async function AccountPage(props: PageProps<"/conto/[id]">) {
  const id = accountIdOf(decodeURIComponent((await props.params).id));
  const sp = await props.searchParams;
  const error = typeof sp.error === "string" ? sp.error : null;
  const psu = psuHeadersFrom(await headers());

  // Prima i movimenti (dalla cache, o dalla banca se è scaduta): il resto li rilegge da lì
  const moved = await loadMovements(psu).catch(() => null);
  const o = await loadOverview(psu);
  const today = todayRome();
  const bank = o.banks.find((b) => b.accounts.some((a) => a.uid === id)) ?? null;
  const linked = bank?.accounts.find((a) => a.uid === id) ?? null;
  const manual = o.manual.find((a) => `m:${a.id}` === id) ?? null;
  if (!linked && !manual) notFound();

  const currency = linked?.currency ?? manual!.currency;
  const amount = linked ? linked.amount : manual!.amount;
  const title = linked ? (linked.nick ?? linked.label) : manual!.name;
  // Il nome con cui il conto compare nei movimenti: non cambia se gliene dai uno tuo
  const name = linked ? `${bank!.bank}, ${linked.label}` : manual!.name;
  const threshold = thresholdOf(o, id);
  const hidden = linked ? !!linked.hidden : !!o.prefs?.[id]?.hidden;
  const slug = accountHref(id).slice("/conto/".length);
  const self = accountHref(id);
  const eur = currency === "EUR";

  const series = eur ? accountSeries(o.days, id, name) : [];
  const changes = [7, 30].map((n) => ({ n, c: seriesChange(series, amount, today, n) }));
  const moves = (moved?.moves ?? o.rawMoves).filter((m) => m.account === name);
  const per = overviewPeriod(o);
  const month = periodOf(today, per);
  const monthMoves = moves.filter((m) => m.currency === currency && m.date <= today && periodOf(m.date, per) === month);
  const income = monthMoves.reduce((s, m) => s + Math.max(0, m.amount), 0);
  const spent = monthMoves.reduce((s, m) => s + Math.min(0, m.amount), 0);
  const canForecast = eur && amount !== null && moves.length > 0;
  const [view, transfers] = await Promise.all([
    canForecast ? loadForecast(o, today, { account: id, threshold }).catch(() => null) : null,
    canForecast ? loadTransfers(o, today).catch(() => []) : [],
  ]);
  const f = view?.forecast ?? null;
  const cat = catOptsOf(o);
  const tips = transfers.filter((t) => t.to === id || t.from === id);
  const bankAmount = linked?.bankAmount ?? null;
  const gap = linked?.manualAt && bankAmount !== null && amount !== null ? Math.round((bankAmount - amount) * 100) / 100 : null;
  const read = linked
    ? linked.manualAt
      ? `scritto a mano il ${when(linked.manualAt)}`
      : linked.staleAt
        ? `banca non raggiungibile, saldo del ${when(linked.staleAt)}`
        : bank!.fetchedAt
          ? `letto ${when(bank!.fetchedAt)}`
          : null
    : `aggiornato ${when(manual!.updatedAt)}`;

  return (
    <main className="container">
      <Nav current="/conto" />
      <AutoRefresh pending={!!bank?.refreshing} />
      <h1 className="page-title">{title}</h1>
      <p className="bank-meta acct-sub">{[bank?.bank ?? "Conto manuale", maskIban(linked?.iban), read].filter(Boolean).join(" · ")}</p>

      {error && <div className="notice error">{error}</div>}
      {sp.ok && <div className="notice ok">Salvato.</div>}
      {linked?.error && <div className="notice error">{linked.error}</div>}

      <section className="hero" aria-label="Saldo">
        <div className={`hero-value${amount !== null && amount < 0 ? " neg" : ""}`}>
          {amount === null ? "—" : eur ? <CountUp value={amount} /> : fmt(amount, currency)}
        </div>
        <div className="hero-chips">
          {amount !== null && changes.map(({ n, c }) => c && (
            <span key={n} className="chip">
              <Delta now={amount} before={amount - c.delta} good="up" suffix={`in ${n} giorni`} />
            </span>
          ))}
        </div>
      </section>

      {linked?.manualAt && (
        <div className="notice acct-fix">
          <span>
            {gap === null
              ? "Questo saldo l’hai scritto tu e copre quello della banca, che ora non risponde."
              : gap === 0
                ? "Questo saldo l’hai scritto tu, e la banca ora dice lo stesso: la correzione non serve più."
                : <>Questo saldo l’hai scritto tu. La banca dice <strong className="money">{fmt(bankAmount!, currency)}</strong>, cioè <strong className="money">{signed(gap, currency)}</strong>.</>}
          </span>
          <form method="post" action="/api/balances">
            <input type="hidden" name="kind" value="account" />
            <input type="hidden" name="id" value={id} />
            <input type="hidden" name="next" value={self} />
            <button className="btn" type="submit" name="action" value="clear">Usa saldo della banca</button>
          </form>
        </div>
      )}
      {tips.map((t) => (
        <div key={`${t.from}-${t.to}`} className="notice">
          {t.to === id ? <>Scende sotto {fmt(threshold!)} il {dayShort(t.below)}. </> : null}
          {transferText(t, today)}
        </div>
      ))}
      {f?.below && !tips.some((t) => t.to === id) && (
        <div className="notice">Scende sotto {fmt(threshold!)} {f.below.date === today ? "già oggi" : `il ${dayShort(f.below.date)}`}, e nessun altro conto ha margine per coprirlo.</div>
      )}

      {eur && (
        <section className="card chart-card">
          <div className="chart-title">Andamento</div>
          {series.length >= 2 ? (
            <>
              <p className="chart-note">Un punto al giorno dal {dayShort(series[0].date)}.{threshold !== null && " La linea tratteggiata è la soglia."}</p>
              <TrendChart points={series} label={`Saldo di ${title}`} threshold={threshold} />
            </>
          ) : (
            <p className="chart-note" style={{ marginBottom: 0 }}>Ogni giorno viene salvato il saldo: da domani qui compare la linea dell’andamento.</p>
          )}
        </section>
      )}

      {(moves.length > 0 || linked?.pair) && (
        <section className="card slip-card" aria-label="Il mese">
          <div>
            <h2 className="slip-title">Questo mese</h2>
            <p className="slip-sub">Tutto quello che passa da qui, giroconti compresi.</p>
          </div>
          <dl className="slip-stats">
            <div><dt>Entrate</dt><dd>{fmt(income, currency)}</dd></div>
            <div><dt>Uscite</dt><dd>{fmt(-spent, currency)}</dd></div>
            {f && (
              <div>
                <dt>Tra 30 giorni</dt>
                <dd>{fmt(f.end)}</dd>
                <span>{f.low.date === today ? "previsto" : <>previsto, minimo <span className="money">{fmt(f.low.balance)}</span> il {dayShort(f.low.date)}</>}</span>
              </div>
            )}
            {linked?.pair && (
              <div>
                <dt>Disponibile</dt>
                <dd>{fmt(linked.pair.available, currency)}</dd>
                <span>contabile <span className="money">{fmt(linked.pair.booked, currency)}</span></span>
              </div>
            )}
          </dl>
          {f && (
            <p className="slip-foot">
              {linked?.pair && Math.abs(linked.pair.available - linked.pair.booked) >= 0.005 && "Il disponibile toglie già le spese in attesa; in alcune banche comprende anche il fido. "}
              <Link href={`/previsione?conto=${encodeURIComponent(id)}`}>Previsione giorno per giorno</Link>
            </p>
          )}
        </section>
      )}

      <section className="card chart-card">
        <div className="bank-head">
          <div className="chart-title">Ultimi movimenti</div>
          {moves.length > 0 && <Link className="btn btn-ghost" href={`/movimenti?conto=${encodeURIComponent(name)}`}>Tutti ›</Link>}
        </div>
        {moves.length === 0 ? (
          <p className="chart-note" style={{ marginBottom: 0 }}>Nessun movimento letto per questo conto.</p>
        ) : (
          <div className="tx-list">
            {moves.slice(0, LAST).map((m) => (
              <Link key={m.id} href={`/movimenti?${new URLSearchParams({ conto: name, q: displayParty(m.party) })}`} className="tx tx-link">
                <TxAvatar party={displayParty(m.party)} color={avatarColor(m.kind, m.amount, m.kind === "out" && m.currency === "EUR" ? CATEGORIES[categorize(m, cat)].color : undefined)} />
                <span className="tx-party">{displayParty(m.party)}</span>
                <span className="tx-meta">{dayShort(m.date)}{m.info?.pending ? " · in attesa" : ""}{m.kind === "internal" ? " · giroconto" : ""}</span>
                <span className={`tx-amount${m.amount > 0 ? " in" : ""}`}>{m.amount > 0 ? "+" : ""}{fmt(m.amount, m.currency)}</span>
              </Link>
            ))}
          </div>
        )}
      </section>

      <AddFold title="Nome, soglia e visibilità" open={error === "Soglia non valida"}>
        <form className="form-grid" method="post" action="/api/accounts/prefs">
          <input type="hidden" name="id" value={slug} />
          {linked && (
            <label>
              Come chiamarlo
              <input name="nick" maxLength={60} placeholder={linked.label} defaultValue={linked.nick} />
            </label>
          )}
          {eur && (
            <label>
              Avvisami se scende sotto (€)
              <input name="threshold" inputMode="decimal" placeholder="es. 100; vuoto = nessun avviso" defaultValue={input(threshold)} />
              <span className="form-note">Guardo il saldo previsto e ti scrivo su Telegram fino a 7 giorni prima, dicendoti da quale conto spostare i soldi.</span>
            </label>
          )}
          <label className="check">
            <input type="checkbox" name="hidden" value="1" defaultChecked={hidden} />
            Nascondi dalla Panoramica (conta comunque nei totali)
          </label>
          <button className="btn btn-primary" type="submit">Salva</button>
        </form>
      </AddFold>

      <details className="card add-fold">
        <summary>
          <span className="add-plus" aria-hidden />
          <span className="form-title">Correggi il saldo</span>
        </summary>
        <div className="add-body">
          <form className="form-grid" method="post" action="/api/balances">
            <input type="hidden" name="kind" value={linked ? "account" : "manual"} />
            <input type="hidden" name="id" value={linked ? id : manual!.id} />
            <input type="hidden" name="next" value={self} />
            {linked && <p className="form-hint">Copre il saldo della banca finché non lo togli. Dopo 3 giorni te lo ricordo.</p>}
            <label>
              Nuovo saldo in {currency}
              <input name="amount" required inputMode="decimal" placeholder="es. 1.234,56" defaultValue={input(amount)} />
            </label>
            <button className="btn btn-primary" type="submit" name="action" value="set">Salva</button>
          </form>
        </div>
      </details>
    </main>
  );
}
