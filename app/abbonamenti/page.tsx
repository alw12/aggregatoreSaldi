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
import { listDeadlines } from "@/lib/deadline-store";
import { repeatLabel, type Deadline } from "@/lib/deadlines";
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
            <span className="row-sub">prossimo addebito {shortDate(s.next)}</span>
          </span>
          <span className="row-end">
            <span className="amount">{s.estimated ? "≈ " : ""}{eur(s.amount)}</span>
            <span className="muted-sum">{s.every ? repeatLabel("monthly", 1, s.every) : "al mese"}</span>
          </span>
        </>
      }
    >
      <span>
        <strong>{eur(s.yearly)}</strong> l’anno. Addebitato {s.every ? repeatLabel("monthly", 1, s.every) : "ogni mese"} dal {monthYear(s.first)}, l’ultimo il {shortDate(s.last)}.{s.estimated && " L’importo cambia ogni volta: è una stima."}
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
        <form method="post" action="/api/subs" className="row-actions">
          <input type="hidden" name="key" value={s.key} />
          <input type="hidden" name="party" value={s.party} />
          <input type="hidden" name="amount" value={s.amount} />
          <button className="btn btn-ghost" type="submit" name="status" value="chiuso">L’ho chiuso</button>
          <button className="btn btn-ghost" type="submit" name="status" value="escluso">Non è una spesa fissa</button>
        </form>
      </div>
    </RowFold>
  );
}

/** Abbonamenti e spese fisse: tutto quello che parte ogni mese, con il costo dell'anno. */
export default async function SubscriptionsPage() {
  let moves: Movement[] = [];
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
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
  }
  const today = todayRome();
  const s = subscriptions(moves, today, cat);
  const marked = s.items.filter((i) => marks[subMarkKey(i)]).length;
  const closed = Object.entries(marks).filter(([, m]) => m.status === "chiuso" || m.status === "escluso");
  // Quelle che la banca non può mostrare (una volta l'anno): le scadenze scritte a mano con un importo
  const yearly = deadlines.filter((d) => d.repeat === "yearly" && d.amount);
  const yearlyShare = yearly.reduce((t, d) => t + (d.amount ?? 0) / (12 * (d.years ?? 1)), 0);
  const groups = s.byCategory.map((c) => ({ ...c, label: CATEGORIES[c.key].label, items: s.items.filter((i) => i.category === c.key) }));

  return (
    <main className="container">
      <Nav current="/abbonamenti" />
      <h1 className="page-title">Abbonamenti</h1>
      <p className="page-lead">
        Quello che torna da solo: abbonamenti, affitto, bollette (anche ogni due mesi), palestra. Tocca una voce per segnarla da disdire o da rivedere.
      </p>

      {error && <div className="notice error">{error}</div>}
      {!hasBanks && !error && <div className="notice">Collega una banca per riconoscere le spese che tornano ogni mese.</div>}

      {s.items.length > 0 ? (
        <>
          <section className="hero" aria-labelledby="sub-label">
            <span id="sub-label" className="hero-label">Spese fisse, al mese</span>
            <div className="hero-value"><CountUp value={s.monthly} good="down" /></div>
            <div className="hero-chips">
              <span className="chip">{eur(s.yearly)} l’anno</span>
              <span className="chip">{s.items.length === 1 ? "1 spesa fissa" : `${s.items.length} spese fisse`}</span>
              {s.raised.length > 0 && (
                <span className="chip chip-warn">+{eur(s.raised.reduce((t, r) => t + (r.amount - (r.previous ?? r.amount)) * 12, 0))} l’anno di aumenti recenti</span>
              )}
              {yearlyShare > 0 && <span className="chip">+{eur(yearlyShare)} al mese di spese annuali</span>}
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

          {yearly.length > 0 && (
            <section className="card bank">
              <div className="bank-head">
                <div className="bank-name">Una volta l’anno</div>
                <div className="bank-sum">{eur(yearlyShare)}<span className="muted-sum"> al mese</span></div>
              </div>
              {yearly.map((d) => (
                <div key={d.id} className="tl-item">
                  <div className="row-main">
                    <div className="row-title"><Link href={`/scadenze?edit=${d.id}#modulo`}>{d.name}</Link></div>
                    <div className="row-sub">{shortDate(d.date)} · {repeatLabel(d.repeat, d.years)} · {eur(d.amount! / (12 * (d.years ?? 1)))} al mese da mettere via</div>
                  </div>
                  <div className="row-end"><span className="amount">{eur(d.amount!)}</span></div>
                </div>
              ))}
            </section>
          )}

          <p className="fineprint">
            Una voce segnata “da disdire” o “da rivedere” ti manda un promemoria su Telegram prima del rinnovo. Quando la tagli, scrivilo in{" "}
            <Link href="/risparmi">Risparmi ottenuti</Link>. Le rate dei prestiti sono in <Link href="/debiti">Debiti</Link>.
          </p>
          <p className="fineprint">
            Una spesa entra qui quando la stessa controparte addebita un importo simile a intervalli regolari (ogni mese, ogni 2, 3 o 6 mesi, ogni anno); esce
            se si ferma. Bollo, assicurazione e altre spese annuali che la banca non ha ancora mostrato si scrivono in <Link href="/scadenze">Scadenze</Link>. Quando una spesa fissa aumenta o ne compare una nuova arriva anche un avviso
            (Panoramica e notifiche).
          </p>
        </>
      ) : (
        hasBanks && !error && <div className="card empty"><p>Nessuna spesa che torna ogni mese, nei movimenti letti finora.</p></div>
      )}
      {closed.length > 0 && (
        <section className="card bank">
          <div className="bank-head"><div className="bank-name">Tolti dall’elenco</div></div>
          {closed.map(([k, m]) => (
            <div key={k} className="tl-item">
              <div className="row-main">
                <div className="row-title">{displayParty(m.party ?? k.split("|")[1])}</div>
                <div className="row-sub">{SUB_STATUS_LABELS[m.status]}, segnato il {shortDate(m.at.slice(0, 10))}{m.status === "chiuso" && " · se addebita ancora torna da solo"}</div>
              </div>
              <form className="row-end" method="post" action="/api/subs">
                <input type="hidden" name="key" value={k} />
                <button className="btn btn-ghost" type="submit" name="status" value="riapri">Rimetti</button>
              </form>
            </div>
          ))}
        </section>
      )}
    </main>
  );
}
