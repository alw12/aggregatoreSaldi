import Link from "next/link";
import { headers } from "next/headers";
import { Nav } from "@/app/nav";
import { HoldingBars } from "@/app/charts";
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
import type { Deadline } from "@/lib/deadlines";
import { listSubMarks } from "@/lib/extras-store";
import { SUB_REMIND_DEFAULT, SUB_STATUS_LABELS, subMarkKey, type SubMark } from "@/lib/sub-reminders";

export const dynamic = "force-dynamic";

const eur = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" }).format(n);
const pct = (n: number) => new Intl.NumberFormat("it-IT", { style: "percent", maximumFractionDigits: 0, signDisplay: "always" }).format(n);
const shortDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("it-IT", { day: "numeric", month: "short", timeZone: "UTC" });
const monthYear = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("it-IT", { month: "short", year: "numeric", timeZone: "UTC" });

/** Segna l'abbonamento da disdire o da rivedere: promemoria su Telegram N giorni prima del rinnovo. */
function MarkForm({ s, mark }: { s: Subscription; mark?: SubMark }) {
  return (
    <form className="sub-cancel sub-mark" method="post" action="/api/subs">
      <input type="hidden" name="party" value={s.party} />
      <select name="status" defaultValue={mark?.status ?? ""} aria-label="Stato">
        <option value="">lo tengo</option>
        <option value="disdire">da disdire</option>
        <option value="rivedere">da rivedere</option>
      </select>
      <label className="sub-mark-days">
        avvisami
        <input name="remindDays" type="number" inputMode="numeric" min={0} max={30} defaultValue={mark?.remindDays ?? SUB_REMIND_DEFAULT} aria-label="Giorni prima" />
        giorni prima
      </label>
      <button className="link-btn" type="submit">Salva</button>
    </form>
  );
}

function Row({ s, reminder, mark }: { s: Subscription; reminder?: Deadline; mark?: SubMark }) {
  return (
    <div className="account">
      <div>
        <div className="account-label">
          {displayParty(s.party)}
          {s.isNew && <span className="badge">nuovo</span>}
          {s.previous !== null && s.previous < s.amount && <span className="badge">aumentato</span>}
          {mark && <span className="badge">{SUB_STATUS_LABELS[mark.status]}</span>}
        </div>
        <div className="account-iban">
          {eur(s.yearly)} l’anno · prossimo il {shortDate(s.next)} · dal {monthYear(s.first)}
        </div>
        {s.previous !== null && s.changedAt && (
          <div className="account-iban">
            Dal {shortDate(s.changedAt)} costa {eur(s.amount)}, prima {eur(s.previous)} ({pct(s.amount / s.previous - 1)})
          </div>
        )}
        {reminder ? (
          <div className="account-iban">⏰ Promemoria per disdire prima del {shortDate(reminder.date)}</div>
        ) : (s.category === "abbonamenti" || s.isNew) && (
          <form className="sub-cancel" method="post" action="/api/deadlines">
            <input type="hidden" name="trial" value="1" />
            <input type="hidden" name="repeat" value="none" />
            <input type="hidden" name="name" value={displayParty(s.party).slice(0, 70)} />
            <input type="hidden" name="date" value={s.next} />
            <input type="hidden" name="amount" value={String(s.amount).replace(".", ",")} />
            <button className="link-btn" type="submit">⏰ Ricordami di disdirlo prima del {shortDate(s.next)}</button>
          </form>
        )}
        <MarkForm s={s} mark={mark} />
      </div>
      <div className="amount">{eur(s.amount)}<span className="muted-sum"> /mese</span></div>
    </div>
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
  const groups = s.byCategory.map((c) => ({ ...c, label: CATEGORIES[c.key].label, items: s.items.filter((i) => i.category === c.key) }));

  return (
    <main className="container">
      <Nav current="/abbonamenti" />
      <h1 className="page-title">Abbonamenti</h1>
      <p className="page-lead">
        Tutto quello che parte ogni mese dai conti collegati, riconosciuto dai movimenti: abbonamenti, bollette, palestra, assicurazioni a rate.
        Le rate dei prestiti sono in <Link href="/debiti">Debiti</Link>.
      </p>

      {error && <div className="notice error">{error}</div>}
      {!hasBanks && !error && <div className="notice">Collega una banca per riconoscere le spese che tornano ogni mese.</div>}

      {s.items.length > 0 ? (
        <>
          <div className="tiles">
            <div className="tile">
              <span className="tile-label">Al mese</span>
              <span className="tile-value">{eur(s.monthly)}</span>
              <span className="tile-sub">{s.items.length === 1 ? "1 spesa fissa" : `${s.items.length} spese fisse`}</span>
            </div>
            <div className="tile">
              <span className="tile-label">All’anno</span>
              <span className="tile-value">{eur(s.yearly)}</span>
              <span className="tile-sub">ai prezzi di oggi</span>
            </div>
            {s.raised.length > 0 && (
              <div className="tile">
                <span className="tile-label">Aumenti recenti</span>
                <span className="tile-value">+{eur(s.raised.reduce((t, r) => t + (r.amount - (r.previous ?? r.amount)) * 12, 0))}</span>
                <span className="tile-sub">l’anno, negli ultimi 90 giorni</span>
              </div>
            )}
          </div>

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
                <div className="bank-sum">{eur(g.monthly)}</div>
              </div>
              {g.items.map((i) => (
                <Row key={i.key} s={i} mark={marks[subMarkKey(i)]} reminder={deadlines.find((d) => d.date >= today && d.name.toLowerCase() === `disdici ${displayParty(i.party).slice(0, 70)}`.toLowerCase())} />
              ))}
            </section>
          ))}

          <p className="fineprint">
            Segna un abbonamento “da disdire” o “da rivedere” e qualche giorno prima del rinnovo arriva un promemoria su Telegram. Quando lo tagli,
            scrivilo in <Link href="/risparmi">Risparmi ottenuti</Link>.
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
    </main>
  );
}
