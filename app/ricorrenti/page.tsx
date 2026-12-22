import Link from "next/link";
import { headers } from "next/headers";
import { Nav } from "@/app/nav";
import { HoldingBars } from "@/app/charts";
import { CountUp } from "@/app/count-up";
import { Icon } from "@/app/icons";
import { RowFold } from "@/app/screen-ui";
import { TxAvatar } from "@/app/avatar";
import { psuHeadersFrom } from "@/lib/data";
import { hasStore, listSessions } from "@/lib/store";
import { loadMovements } from "@/lib/transactions";
import { listDebts } from "@/lib/debts";
import { loadCatOpts } from "@/lib/cat-store";
import { CATEGORIES, type CatOpts } from "@/lib/categories";
import { displayParty } from "@/lib/party";
import { todayRome } from "@/lib/history";
import type { Movement } from "@/lib/flows";
import { subscriptions, type Subscription } from "@/lib/subscriptions";
import { recurringSpending } from "@/lib/budget";
import { analysisMoves } from "@/lib/analysis-store";
import { bankCosts, type BankCosts } from "@/lib/bank-costs";
import { BankCostsSection } from "./bank-costs";
import { listDeadlines } from "@/lib/deadline-store";
import type { Deadline } from "@/lib/deadlines";
import { listSubMarks } from "@/lib/extras-store";
import { SUB_REMIND_DEFAULT, SUB_STATUS_LABELS, subMarkKey, type SubMark } from "@/lib/sub-reminders";

export const dynamic = "force-dynamic";

const eur = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" }).format(n);
const pct = (n: number) => new Intl.NumberFormat("it-IT", { style: "percent", maximumFractionDigits: 0, signDisplay: "always" }).format(n);
const shortDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("it-IT", { day: "numeric", month: "short", timeZone: "UTC" });
const monthYear = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("it-IT", { month: "short", year: "numeric", timeZone: "UTC" });

/** Lo tengo, da disdire o da rivedere: un tocco; con un segno, promemoria su Telegram N giorni prima del rinnovo. */
function MarkForm({ s, mark }: { s: Subscription; mark?: SubMark }) {
  const days = mark?.remindDays ?? SUB_REMIND_DEFAULT;
  return (
    <form className="sub-mark" method="post" action="/api/subs">
      <input type="hidden" name="party" value={s.party} />
      <div className="count-pick" role="group" aria-label="Cosa fare">
        {([["", "Lo tengo"], ["disdire", "Da disdire"], ["rivedere", "Da rivedere"]] as const).map(([v, label]) => (
          <button key={v || "tengo"} className="count-opt" type="submit" name="status" value={v} aria-pressed={(mark?.status ?? "") === v}>
            {label}
          </button>
        ))}
      </div>
      <label className="sub-mark-days">
        Promemoria
        <input name="remindDays" type="number" inputMode="numeric" min={0} max={30} defaultValue={days} aria-label="Giorni prima del rinnovo" />
        giorni prima del rinnovo
      </label>
    </form>
  );
}

function Row({ s, reminder, mark }: { s: Subscription; reminder?: Deadline; mark?: SubMark }) {
  const name = displayParty(s.party);
  const shared = s.mine < s.amount - 0.005;
  const raised = s.previous !== null && s.previous < s.amount;
  return (
    <RowFold
      head={
        <>
          <TxAvatar party={name} color={`var(--c${CATEGORIES[s.category].color})`} />
          <span className="row-main">
            <span className="row-title">
              {name}
              {s.isNew && <span className="badge">nuovo</span>}
              {raised && <span className="badge">aumentato</span>}
              {mark && <span className="badge">{SUB_STATUS_LABELS[mark.status]}</span>}
            </span>
            <span className="row-sub">prossimo il {shortDate(s.next)}</span>
          </span>
          <span className="row-end">
            <span className="amount">{eur(s.mine)}</span>
            <span className="muted-sum">{shared ? <>la tua quota di <span className="amount">{eur(s.amount)}</span></> : "al mese"}</span>
          </span>
        </>
      }
    >
      <span>
        <strong>{eur(s.yearly)}</strong> l’anno{shared && <> (la tua quota: <strong>{eur(s.mine * 12)}</strong>)</>}. Addebitato ogni mese dal {monthYear(s.first)}, l’ultimo il {shortDate(s.last)}.
        {s.previous !== null && s.changedAt && (
          <> Dal {shortDate(s.changedAt)} costa <strong>{eur(s.amount)}</strong>, prima {eur(s.previous)} ({pct(s.amount / s.previous - 1)}).</>
        )}
      </span>
      <MarkForm s={s} mark={mark} />
      <div className="row-actions">
        {reminder ? (
          <span className="tx-dim">Promemoria in Scadenze: disdire prima del {shortDate(reminder.date)}</span>
        ) : (
          <form method="post" action="/api/deadlines">
            <input type="hidden" name="trial" value="1" />
            <input type="hidden" name="repeat" value="none" />
            <input type="hidden" name="name" value={name.slice(0, 70)} />
            <input type="hidden" name="date" value={s.next} />
            <input type="hidden" name="amount" value={String(s.amount).replace(".", ",")} />
            <button className="btn btn-ghost" type="submit"><Icon name="calendar" size={16} /> Ricordami di disdirlo prima del {shortDate(s.next)}</button>
          </form>
        )}
        <Link className="btn btn-ghost" href={`/movimenti?q=${encodeURIComponent(name)}`}>Vedi i movimenti</Link>
      </div>
    </RowFold>
  );
}

/** Ricorrenti: tutto quello che parte ogni mese alla tua quota, le rate a parte e, in fondo, quanto costano i conti. */
export default async function RecurringPage(props: PageProps<"/ricorrenti">) {
  const sp = await props.searchParams;
  const formError = typeof sp.error === "string" ? sp.error : null;
  let moves: Movement[] = [];
  let adjusted: Movement[] = [];
  let costs: BankCosts | null = null;
  const today = todayRome();
  let cat: CatOpts = {};
  let hasBanks = false;
  let error: string | null = null;
  let deadlines: Deadline[] = [];
  let marks: Record<string, SubMark> = {};
  if (hasStore()) {
    try {
      const psu = psuHeadersFrom(await headers());
      [hasBanks, moves, cat, deadlines, marks] = await Promise.all([
        listSessions().then((s) => s.length > 0),
        listSessions().then((s) => (s.length ? loadMovements(psu).then((r) => r.moves) : [])),
        listDebts().then(loadCatOpts),
        listDeadlines().catch(() => []),
        listSubMarks(),
      ]);
      adjusted = await analysisMoves(moves);
      const sessions = await listSessions();
      if (sessions.length) costs = bankCosts(moves, today, sessions.map((x) => x.aspsp.name));
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
  }
  const s = subscriptions(moves, today, cat, adjusted);
  // Le rate hanno il loro piano in Debiti: qui si vedono a parte, fuori dal totale
  const loans = recurringSpending(adjusted, today, cat).filter((r) => r.category === "rate");
  const loansTotal = loans.reduce((t, r) => t + r.amount, 0);
  const sharedAny = s.mineMonthly < s.monthly - 0.005;
  const marked = s.items.filter((i) => marks[subMarkKey(i)]).length;
  const groups = s.byCategory.map((c) => {
    const items = s.items.filter((i) => i.category === c.key);
    return { ...c, monthly: items.reduce((t, i) => t + i.mine, 0), label: CATEGORIES[c.key].label, items };
  });

  const rateCard = loans.length > 0 && (
    <section className="card bank">
      <div className="bank-head">
        <div className="bank-name">Rate</div>
        <div className="bank-sum">{eur(loansTotal)}<span className="muted-sum"> al mese</span></div>
      </div>
      {loans.map((r) => (
        <div key={r.key} className="account">
          <div>
            <div className="account-label">{displayParty(r.party)}</div>
            <div className="account-iban">prossimo il {shortDate(r.next)}</div>
          </div>
          <div className="amount">{eur(r.amount)}</div>
        </div>
      ))}
      <p className="chart-note" style={{ margin: "12px 0 0" }}>Quando finiscono e quanto risparmi restituendo prima: <Link href="/debiti">Debiti</Link>.</p>
    </section>
  );

  return (
    <main className="container">
      <Nav current="/ricorrenti" />
      <h1 className="page-title">Ricorrenti</h1>
      <p className="page-lead">
        Quello che parte da solo ogni mese: abbonamenti, bollette, palestra, e quanto ti <a href="#costi">costano i conti</a>. Tocca una voce per segnarla da disdire o da rivedere.
      </p>

      {error && <div className="notice error">{error}</div>}
      {formError && <div className="notice error">{formError}</div>}
      {!hasBanks && !error && <div className="notice">Collega una banca per riconoscere le spese che tornano ogni mese.</div>}

      {s.items.length > 0 ? (
        <>
          <section className="hero" aria-labelledby="sub-label">
            <span id="sub-label" className="hero-label">Spese fisse, al mese</span>
            <div className="hero-value"><CountUp value={s.mineMonthly} good="down" /></div>
            <div className="hero-chips">
              <span className="chip"><span className="hero-alt-value">{eur(s.mineMonthly * 12)}</span> l’anno</span>
              {sharedAny && <span className="chip">per intero <span className="hero-alt-value">{eur(s.monthly)}</span> al mese</span>}
              {loans.length > 0 && <span className="chip">con le rate <span className="hero-alt-value">{eur(s.mineMonthly + loansTotal)}</span> al mese</span>}
              <span className="chip">{s.items.length === 1 ? "1 spesa fissa" : `${s.items.length} spese fisse`}</span>
              {s.raised.length > 0 && (
                <span className="chip chip-warn">+{eur(s.raised.reduce((t, r) => t + (r.amount - (r.previous ?? r.amount)) * 12, 0))} l’anno di aumenti recenti</span>
              )}
              {marked > 0 && <span className="chip">{marked} da sistemare</span>}
            </div>
          </section>

          {groups.length > 1 && (
            <section className="card chart-card">
              <HoldingBars
                caption="Per categoria, al mese"
                rows={groups.map((g) => ({ key: g.key, label: g.label, value: g.monthly, sub: g.count === 1 ? "1 spesa" : `${g.count} spese` }))}
              />
            </section>
          )}

          {groups.map((g) => (
            <section key={g.key} className="card bank">
              <div className="bank-head">
                <div className="bank-name">{g.label}</div>
                <div className="bank-sum">{eur(g.monthly)}<span className="muted-sum"> al mese</span></div>
              </div>
              <div className="row-list">
              {g.items.map((i) => (
                <Row key={i.key} s={i} mark={marks[subMarkKey(i)]} reminder={deadlines.find((d) => d.date >= today && d.name.toLowerCase() === `disdici ${displayParty(i.party).slice(0, 70)}`.toLowerCase())} />
              ))}
              </div>
            </section>
          ))}

          {rateCard}

          {sharedAny && (
            <p className="fineprint">Per le spese divise con altri conta la tua quota, come in Bilancio; accanto trovi l’importo intero addebitato.</p>
          )}
          <p className="fineprint">
            Una voce segnata “da disdire” o “da rivedere” ti manda un promemoria su Telegram prima del rinnovo. Quando la tagli, scrivilo in{" "}
            <Link href="/bilancio/anno#risparmi">Risparmi ottenuti</Link>. Le rate dei prestiti sono fuori dal totale.
          </p>
          <p className="fineprint">
            Una spesa entra qui quando la stessa controparte addebita un importo simile una volta al mese, per almeno due mesi; esce se si ferma per più
            di 40 giorni. Gli abbonamenti annuali non si vedono. Quando una spesa fissa aumenta o ne compare una nuova arriva anche un avviso
            (Panoramica e notifiche).
          </p>
        </>
      ) : (
        hasBanks && !error && <div className="card empty"><p>Nessuna spesa che torna ogni mese, nei movimenti letti finora.</p></div>
      )}

      {s.items.length === 0 && rateCard}

      {costs && <BankCostsSection costs={costs} />}
    </main>
  );
}
