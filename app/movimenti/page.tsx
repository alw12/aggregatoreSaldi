import Link from "next/link";
import { listAccountPrefs } from "@/lib/account-prefs";
import { movementLabels } from "@/lib/accounts";
import type { CSSProperties } from "react";
import { headers } from "next/headers";
import { Nav } from "@/app/nav";
import { Icon } from "@/app/icons";
import { ScrollIntoView } from "@/app/scroll-into-view";
import { psuHeadersFrom } from "@/lib/data";
import { hasStore, listSessions } from "@/lib/store";
import { loadMovements, withOlder, type MovementsResult } from "@/lib/transactions";
import type { Kind, Movement } from "@/lib/flows";
import { todayRome } from "@/lib/history";
import { listDebts } from "@/lib/debts";
import { listCustomCategories, loadCatOpts } from "@/lib/cat-store";
import { TxAvatar, avatarColor } from "../avatar";
import { CATEGORIES, categorize, isCategory, type CatOpts, type CategoryKey } from "@/lib/categories";
import { displayParty } from "@/lib/party";
import { moveDetails } from "@/lib/move-details";
import { paidWithCard } from "@/lib/card-spend";
import { linkedAccounts, listCardAccounts } from "@/lib/card-names";
import { getBudget } from "@/lib/budget-store";
import { CALENDAR, periodOf, periodRange, type PeriodCfg } from "@/lib/period";
import { allTagNames, listOneOffTags, loadTagStore } from "@/lib/tag-store";
import { resolveTags, sameTag, type TagStore } from "@/lib/tags";
import { listReceipts } from "@/lib/receipt-store";
import { receiptsByMove, type Receipt } from "@/lib/receipts";
import { listCredits, type Credit } from "@/lib/credit-store";
import { countMode, EXCLUDE_TAG, isExcludeTag, ONE_OFF_TAG, reversals, STORNO_TAG } from "@/lib/analysis";
import { payPeriod } from "@/lib/pay-period";

export const dynamic = "force-dynamic";

const PAGE = 60;

const eur = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" }).format(n);
const eur0 = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: "always" }).format(n);
const monthName = (ym: string) => new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("it-IT", { month: "long", year: "numeric", timeZone: "UTC" });
const shortDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("it-IT", { day: "numeric", month: "short", timeZone: "UTC" });
const dayLong = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const daysBefore = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
};
const TAG: Partial<Record<Kind, string>> = { invest: "messo da parte", internal: "giroconto" };

/** I tipi di movimento, come pastiglie di filtro. */
const KINDS: { key: "" | Kind; label: string }[] = [
  { key: "", label: "Tutti" },
  { key: "out", label: "Uscite" },
  { key: "in", label: "Entrate" },
  { key: "invest", label: "Messi da parte" },
  { key: "internal", label: "Giroconti" },
];
const isKind = (v: unknown): v is Kind => v === "in" || v === "out" || v === "invest" || v === "internal";

type Filters = { q: string; mese: string; cat: CategoryKey | ""; conto: string; tipo: Kind | ""; etichetta: string; carta: string; storico: "" | "1" };

/** Indirizzo di Movimenti con i filtri dati (quelli vuoti non compaiono). */
function href(f: Filters, extra: Record<string, string> = {}) {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries({ ...f, ...extra })) if (v) sp.set(k, v);
  const s = sp.toString();
  return s ? `/movimenti?${s}` : "/movimenti";
}

/** Un movimento passa i filtri: testo (controparte, causale, conto, etichette), mese dei conti, categoria, conto, tipo, etichetta. */
function matches(m: Movement, f: Filters, cat: CatOpts, p: PeriodCfg, tags: string[], linked: Record<string, string>): boolean {
  if (f.etichetta && !tags.some((t) => sameTag(t, f.etichetta))) return false;
  if (f.tipo && m.kind !== f.tipo) return false;
  if (f.mese && periodOf(m.date, p) !== f.mese) return false;
  if (f.conto && m.account !== f.conto) return false;
  // La carta dalle ultime 4 cifre, o dal conto a cui è collegata quando la banca non le scrive (es. Revolut)
  if (f.carta && paidWithCard(m, linked) !== f.carta) return false;
  if (f.cat && (m.kind !== "out" || m.currency !== "EUR" || categorize(m, cat) !== f.cat)) return false;
  if (f.q) {
    const hay = `${m.party} ${displayParty(m.party)} ${m.info?.text ?? ""} ${m.account} ${tags.join(" ")}`.toLowerCase();
    if (!f.q.toLowerCase().split(/\s+/).every((w) => hay.includes(w))) return false;
  }
  return true;
}

const COUNT_MODES = [
  { mode: "normale", label: "Normale", hint: "Conta ovunque: totali, medie, budget e avvisi." },
  { mode: "una-tantum", label: "Una tantum", hint: "Conta nei totali, ma resta fuori da medie, spesa abituale e avvisi del budget." },
  { mode: "non-contare", label: "Non contare", hint: "Fuori da tutto: spese, entrate, budget, report e previsioni. Resta qui nella lista." },
] as const;

/** Cosa dice la banca del movimento: si apre toccando la riga. In testa, come contarlo. */
function MoveInfoList({ m, tags, back, credits, oneOff, receipt }: { receipt: Receipt | null; m: Movement; tags: string[]; back: string; credits: Credit[]; oneOff: string[] }) {
  const d = moveDetails(m);
  const mode = countMode(tags, oneOff);
  return (
    <dl className="tx-details">
      {m.kind !== "internal" && (
        <>
          <dt>Come contarlo</dt>
          <dd className="count-edit">
            <form className="count-pick" method="post" action="/api/tags" aria-label="Come contare questo movimento">
              <input type="hidden" name="action" value="count" />
              <input type="hidden" name="id" value={m.id} />
              <input type="hidden" name="back" value={back} />
              {COUNT_MODES.filter((c) => c.mode !== "una-tantum" || m.amount < 0).map((c) => (
                <button key={c.mode} className="count-opt" type="submit" name="mode" value={c.mode} aria-pressed={mode === c.mode}>
                  {c.label}
                </button>
              ))}
            </form>
            <span className="tx-dim">{COUNT_MODES.find((c) => c.mode === mode)!.hint}</span>
          </dd>
        </>
      )}
      {m.kind === "out" && m.currency === "EUR" && (
        <>
          <dt>Divisa / da ricevere</dt>
          <dd className="tag-edit">
            {credits.length > 0 && (
              <span className="tx-dim">
                Tua quota {eur(Math.max(0, -m.amount - credits.reduce((s, c) => s + c.amount, 0)))} su {eur(-m.amount)}
              </span>
            )}
            {credits.map((c) => (
              <Link key={c.id} className="tag-chip credit-chip" href="/crediti">
                <Icon name="coins" size={12} /> {c.person}, {eur(c.amount)}
                {c.closed ? " · saldato" : ""}
              </Link>
            ))}
            <details className="credit-fold">
              <summary>{credits.length ? "Anche per qualcun altro" : "Anticipata per qualcuno?"}</summary>
              <form className="tag-add credit-add" method="post" action="/api/credits">
                <input type="hidden" name="action" value="add" />
                <input type="hidden" name="moveId" value={m.id} />
                <input type="hidden" name="back" value={back} />
                <input name="person" placeholder="Chi, es. Marco Bianchi" aria-label="Per chi" maxLength={60} required />
                <input name="amount" inputMode="decimal" placeholder={`${eur(-m.amount).replace(/\s?€/, "")} €`} aria-label="Quanto ti deve" className="credit-amount" />
                <button className="btn btn-ghost" type="submit">Segna</button>
              </form>
            </details>
            {credits.length === 0 && (
              <details className="credit-fold">
                <summary>Divisa con altri?</summary>
                <form className="tag-add credit-add" method="post" action="/api/credits">
                  <input type="hidden" name="action" value="split" />
                  <input type="hidden" name="moveId" value={m.id} />
                  <input type="hidden" name="back" value={back} />
                  <input name="people" placeholder="es. Domenico, Antonio (o Domenico 30, Antonio 30)" aria-label="Con chi" maxLength={200} required />
                  <select name="mode" defaultValue="uguale" aria-label="Come">
                    <option value="uguale">in parti uguali</option>
                    <option value="percentuale">in percentuale</option>
                    <option value="importo">a importi fissi</option>
                  </select>
                  <button className="btn btn-ghost" type="submit">Dividi</button>
                </form>
              </details>
            )}
          </dd>
        </>
      )}
      {m.amount < 0 && m.kind === "out" && (
        <>
          <dt>Scontrino</dt>
          <dd>
            <Link href={`/scontrini?m=${encodeURIComponent(m.id)}`}>{receipt ? (receipt.photo ? "Vedi scontrino e garanzia" : "Vedi garanzia") : "Aggiungi scontrino o garanzia"}</Link>
          </dd>
        </>
      )}
      <dt>Etichette</dt>
      <dd className="tag-edit">
        {tags.map((t) => (
          <form key={t} className="tag-chip" method="post" action="/api/tags">
            <Link href={`/etichette?t=${encodeURIComponent(t)}`}><Icon name="tag" size={12} /> {t}</Link>
            <input type="hidden" name="action" value="remove" />
            <input type="hidden" name="id" value={m.id} />
            <input type="hidden" name="tag" value={t} />
            <input type="hidden" name="back" value={back} />
            <button type="submit" aria-label={`Togli l’etichetta ${t}`} title="Togli">×</button>
          </form>
        ))}
        <form className="tag-add" method="post" action="/api/tags">
          <input type="hidden" name="action" value="add" />
          <input type="hidden" name="id" value={m.id} />
          <input type="hidden" name="back" value={back} />
          <input name="tag" list="tag-names" placeholder={tags.length ? "Altra etichetta" : "es. Lisbona 2026"} aria-label="Nuova etichetta" maxLength={40} required />
          <button className="btn btn-ghost" type="submit">Aggiungi</button>
        </form>
      </dd>
      <dt>Quando</dt>
      <dd>
        {dayLong(d.date)}
        {d.time ? `, ore ${d.time}` : <span className="tx-dim"> · ora non indicata dalla banca</span>}
        {d.pending && <span className="tx-tag">in attesa</span>}
      </dd>
      {(d.booked || d.valueDate) && (
        <>
          <dt>Sul conto</dt>
          <dd>
            {d.booked && `contabilizzato il ${shortDate(d.booked)}`}
            {d.booked && d.valueDate && " · "}
            {d.valueDate && `valuta ${shortDate(d.valueDate)}`}
          </dd>
        </>
      )}
      <dt>Dove</dt>
      <dd>
        {d.place || d.address ? [d.address, d.place].filter(Boolean).join(", ") : <span className="tx-dim">non indicato dalla banca</span>}
        {d.mapQuery && (
          <>
            {" · "}
            <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(d.mapQuery)}`} target="_blank" rel="noopener noreferrer">
              mappa
            </a>
          </>
        )}
      </dd>
      <dt>Online?</dt>
      <dd>
        {d.channel === "online" ? <strong>Sì, online</strong> : d.channel === "store" || d.channel === "atm" ? <strong>No, {d.channelLabel.toLowerCase()}</strong> : d.channelLabel}
        {d.why && <span className="tx-dim"> · {d.why}</span>}
      </dd>
      {d.mcc && (
        <>
          <dt>Esercente</dt>
          <dd>{d.mcc}</dd>
        </>
      )}
      {d.card && (
        <>
          <dt>Carta</dt>
          <dd>•••• {d.card}</dd>
        </>
      )}
      {d.original && (
        <>
          <dt>Importo originale</dt>
          <dd>{d.original}</dd>
        </>
      )}
      <dt>Conto</dt>
      <dd>{m.account}</dd>
      {d.note && (
        <>
          <dt>Nota</dt>
          <dd>{d.note}</dd>
        </>
      )}
      <dt>Descrizione</dt>
      <dd className="tx-raw">
        {d.text}
        {d.code && <span className="tx-dim"> · {d.code}</span>}
      </dd>
      {!m.info && <dd className="tx-dim tx-wide">Gli altri dettagli (indirizzo, codice esercente, data dell’acquisto) arrivano alla prossima lettura dalla banca.</dd>}
    </dl>
  );
}

/** Tutti i movimenti dei conti collegati, giorno per giorno: cerca, filtra e apri ognuno per i dettagli. */
export default async function MovementsPage({ searchParams }: PageProps<"/movimenti">) {
  const sp = await searchParams;
  const str = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string).trim() : "");
  // Le categorie personalizzate si registrano leggendole: servono già per il filtro
  if (str("cat").startsWith("x_") && hasStore()) await listCustomCategories().catch(() => ({}));
  const f: Filters = {
    q: str("q").slice(0, 60),
    mese: /^\d{4}-\d{2}$/.test(str("mese")) ? str("mese") : "",
    cat: isCategory(str("cat")) ? (str("cat") as CategoryKey) : "",
    conto: str("conto"),
    tipo: isKind(str("tipo")) ? (str("tipo") as Kind) : "",
    etichetta: str("etichetta").slice(0, 60),
    // Ultime 4 cifre della carta (da Spese per carta)
    carta: /^\d{4}$/.test(str("carta")) ? str("carta") : "",
    storico: str("storico") === "1" ? "1" : "",
  };
  // Il movimento appena modificato (etichette): resta aperto al ritorno
  const opened = str("aperto");
  const shown = Math.min(5000, Math.max(PAGE, Number(str("n")) || PAGE));

  let data: MovementsResult | null = null;
  let cat: CatOpts = {};
  let hasBanks = false;
  let error: string | null = null;
  let p: PeriodCfg = CALENDAR;
  let tagStore: TagStore = {};
  let credits: Credit[] = [];
  let receiptList: Receipt[] = [];
  let oneOffTags: string[] = [];
  let linked: Record<string, string> = {};
  let labels: Record<string, string> = {};
  if (hasStore()) {
    try {
      const psu = psuHeadersFrom(await headers());
      // Tutto insieme: ogni lettura è un giro fino a Redis
      let budget;
      [hasBanks, budget, data, cat, tagStore, credits, oneOffTags, receiptList] = await Promise.all([
        listSessions().then((s) => s.length > 0),
        getBudget().catch(() => null),
        listSessions().then((s) => (s.length ? loadMovements(psu).then(async (r) => (f.storico ? { ...r, moves: await withOlder(r.moves) } : r)) : null)),
        // Le rate dei prestiti si riconoscono dall'importo, qualunque sia la controparte
        listDebts().catch(() => []).then(loadCatOpts),
        loadTagStore().catch(() => ({})),
        listCredits().catch(() => []),
        listOneOffTags().catch(() => []),
        listReceipts().catch(() => []),
      ]);
      // Il mese dei conti (dal 1° o dal giorno scelto in Budget)
      p = payPeriod(budget, data?.moves ?? []);
      labels = movementLabels(await listSessions(), await listAccountPrefs().catch(() => ({})));
      if (f.carta) linked = linkedAccounts(await listCardAccounts().catch(() => ({})));
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
  }

  const today = todayRome();
  const yesterday = daysBefore(today, 1);
  const all = data?.moves ?? [];
  const months = [...new Set(all.map((m) => periodOf(m.date, p)))].sort().reverse();
  const accounts = [...new Set(all.map((m) => m.account))].sort((a, b) => a.localeCompare(b));
  // Il nome scelto da te, solo da mostrare: filtri e indirizzi usano quello della banca
  const accountLabel = (name: string) => labels[name] ?? name;
  const tagged = resolveTags(all, tagStore);
  const tagNames = allTagNames(tagStore);
  const tagsOf = (m: Movement) => tagged.get(m.id) ?? [];
  const receipts = receiptsByMove(all, receiptList);
  const reversed = reversals(all, tagged);
  const found = all.filter((m) => matches(m, f, cat, p, tagsOf(m), linked));
  const visible = found.slice(0, shown);
  // I filtri attivi (tranne il tipo, che ha le sue pastiglie), ognuno si toglie con un tocco
  const activeFilters: { key: keyof Filters; label: string }[] = [
    ...(f.q ? [{ key: "q" as const, label: `“${f.q}”` }] : []),
    ...(f.mese ? [{ key: "mese" as const, label: monthName(f.mese) }] : []),
    ...(f.cat ? [{ key: "cat" as const, label: CATEGORIES[f.cat].label }] : []),
    ...(f.etichetta ? [{ key: "etichetta" as const, label: f.etichetta }] : []),
    ...(f.conto ? [{ key: "conto" as const, label: accountLabel(f.conto) }] : []),
    ...(f.carta ? [{ key: "carta" as const, label: `Carta •••• ${f.carta}` }] : []),
  ];
  // I totali non contano giroconti, stornati e movimenti segnati "Non contare"
  const counted = found.filter((m) => m.currency === "EUR" && m.kind !== "internal" && !reversed.has(m.id));
  const sumIn = counted.filter((m) => m.amount > 0).reduce((s, m) => s + m.amount, 0);
  const sumOut = counted.filter((m) => m.amount < 0).reduce((s, m) => s - m.amount, 0);
  // Raggruppati per giorno, dal più recente
  const days: { date: string; moves: Movement[] }[] = [];
  for (const m of visible) {
    const last = days.at(-1);
    if (last && last.date === m.date) last.moves.push(m);
    else days.push({ date: m.date, moves: [m] });
  }
  const dayLabel = (iso: string) => (iso === today ? "Oggi" : iso === yesterday ? "Ieri" : dayLong(iso));
  const oldest = all.at(-1)?.date ?? null;
  const historyMonths = oldest ? Math.max(0, Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${oldest}T00:00:00Z`)) / (30.44 * 86_400_000))) : 0;

  return (
    <main className="container">
      <Nav current="/movimenti" />
      <div className="bank-head">
        <h1 className="page-title">Movimenti</h1>
        <div className="head-acts">
          {all.length > 0 && <a className="btn btn-ghost" href="/api/movements/export" download aria-label="Scarica i movimenti in CSV">CSV</a>}
          <Link className="btn" href="/aggiungi" aria-label="Aggiungi una spesa a mano">Aggiungi</Link>
        </div>
      </div>
      <p className="page-lead">
        Tocca un movimento per i dettagli, per cambiargli categoria o etichetta, o per toglierlo dai conti.
      </p>

      {error && <div className="notice error">{error}</div>}
      {str("error") && <div className="notice error">{str("error").slice(0, 160)}</div>}
      {!hasBanks && !error && (
        <div className="card empty">
          <p>I movimenti arrivano dalle banche collegate.</p>
          <Link className="btn btn-primary" href="/connect">Collega una banca</Link>
        </div>
      )}
      {data && data.errors.length > 0 && (
        <div className="notice">
          Non letti: {data.errors.join("; ")}. Se il consenso è vecchio, ricollega la banca da <Link href="/connect">Collega banca</Link> per dare accesso ai movimenti.
        </div>
      )}

      {all.length > 0 && (
        <>
          <form className="tx-filters" method="get" action="/movimenti" role="search">
            <div className="search-field">
              <Icon name="search" size={18} />
              <input type="search" name="q" defaultValue={f.q} placeholder="Cerca nei movimenti" aria-label="Cerca tra i movimenti" autoFocus={str("cerca") === "1"} />
              <button className="btn btn-primary search-go" type="submit">Cerca</button>
            </div>
            {f.tipo && <input type="hidden" name="tipo" value={f.tipo} />}
            {f.carta && <input type="hidden" name="carta" value={f.carta} />}
            {f.storico && <input type="hidden" name="storico" value="1" />}
            <details className="tx-filter-fold" open={!!(f.mese || f.cat || f.etichetta || f.conto) || undefined}>
              <summary>
                Filtri{activeFilters.length > 0 && <span className="filter-count">{activeFilters.length}</span>}
              </summary>
              <div className="tx-selects">
                <select name="mese" defaultValue={f.mese} aria-label="Mese">
                  <option value="">Tutti i mesi</option>
                  {months.map((m) => (
                    <option key={m} value={m}>{monthName(m)}</option>
                  ))}
                </select>
                <select name="cat" defaultValue={f.cat} aria-label="Categoria">
                  <option value="">Tutte le categorie</option>
                  {(Object.keys(CATEGORIES) as CategoryKey[]).map((k) => (
                    <option key={k} value={k}>{CATEGORIES[k].label}</option>
                  ))}
                </select>
                {tagNames.length > 0 && (
                  <select name="etichetta" defaultValue={f.etichetta} aria-label="Etichetta">
                    <option value="">Tutte le etichette</option>
                    {tagNames.map((t) => (
                      <option key={t} value={t}>{t}</option>
                    ))}
                  </select>
                )}
                {accounts.length > 1 && (
                  <select name="conto" defaultValue={f.conto} aria-label="Conto">
                    <option value="">Tutti i conti</option>
                    {accounts.map((a) => (
                      <option key={a} value={a}>{accountLabel(a)}</option>
                    ))}
                  </select>
                )}
              </div>
              <div className="tx-actions">
                <button className="btn btn-primary" type="submit">Applica</button>
              </div>
            </details>
          </form>

          {activeFilters.length > 0 && (
            <div className="filter-chips" aria-label="Filtri attivi">
              {activeFilters.map((a) => (
                <Link key={a.key} className="filter-chip" href={href({ ...f, [a.key]: "" })} aria-label={`Togli il filtro ${a.label}`}>
                  {a.label} <span aria-hidden>×</span>
                </Link>
              ))}
              {activeFilters.length > 1 && <Link className="filter-clear" href={f.tipo ? href({ q: "", mese: "", cat: "", conto: "", tipo: f.tipo, etichetta: "", carta: "", storico: f.storico }) : "/movimenti"}>Togli tutti</Link>}
            </div>
          )}

          <datalist id="tag-names">
            {[...tagNames, ...[ONE_OFF_TAG, EXCLUDE_TAG, STORNO_TAG].filter((b) => !tagNames.some((t) => sameTag(t, b)))].map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>

          <nav className="periods periods-scroll" aria-label="Tipo di movimento">
            {KINDS.map((k) => (
              <Link key={k.key || "tutti"} className="period" href={href(f, { tipo: k.key })} aria-current={f.tipo === k.key ? "page" : undefined}>
                {k.label}
              </Link>
            ))}
          </nav>

          <p className="chart-note tx-summary">
            <strong>{found.length}</strong> {found.length === 1 ? "movimento" : "movimenti"}
            {f.mese && periodRange(f.mese, p) && <> dal {periodRange(f.mese, p)!.replace(" – ", " al ")}</>}
            {found.length > 0 && (
              <>
                {" · "}entrate <strong className="up">+{eur0(sumIn)}</strong> · uscite <strong>−{eur0(sumOut)}</strong>
              </>
            )}
            {f.cat && <> · <Link href={`/report${f.mese ? `?mese=${f.mese}` : ""}`}>categorie nel Report</Link></>}
            {f.etichetta && <> · <Link href={`/etichette?t=${encodeURIComponent(f.etichetta)}`}>riepilogo dell’etichetta</Link></>}
          </p>

          {found.length === 0 ? (
            <div className="card empty">
              <p>Nessun movimento con questi filtri.</p>
              <Link className="btn" href="/movimenti">Togli i filtri</Link>
            </div>
          ) : (
            <div className="card tx-card tx-feed">
            {days.map((d) => {
              const net = d.moves.filter((m) => m.currency === "EUR" && m.kind !== "internal").reduce((s, m) => s + m.amount, 0);
              return (
                <section key={d.date} className="tx-day" aria-label={dayLabel(d.date)}>
                  <h2 className="tx-day-head">
                    <span>{dayLabel(d.date)}</span>
                    {d.moves.length > 1 && <span className={`tx-day-sum${net > 0 ? " in" : ""}`}>{net > 0 ? "+" : ""}{eur(net)}</span>}
                  </h2>
                  <div>
                    {d.moves.map((m) => (
                      <details key={m.id} className="tx-item" id={`mv-${m.id.replace(/[^\w-]/g, "_")}`} open={opened === m.id || undefined}>
                        <summary className="tx">
                          <TxAvatar party={displayParty(m.party)} color={avatarColor(m.kind, m.amount, m.kind === "out" && m.currency === "EUR" ? CATEGORIES[categorize(m, cat)].color : undefined)} />
                          <span className="tx-party">
                            {displayParty(m.party)}
                            {m.cash ? <span className="tx-tag">nei contanti</span> : TAG[m.kind] && accounts.length > 1 && <span className="tx-tag">{TAG[m.kind]}</span>}
                            {receipts.has(m.id) && <span className="tx-tag">scontrino</span>}
                            {m.info?.pending && <span className="tx-tag">in attesa</span>}
                            {reversed.has(m.id) && (
                              <span className="tx-tag" title={reversed.get(m.id) ? "Si annulla con il movimento opposto: fuori da spese, entrate, budget e report" : "Segnato da non contare: fuori da spese, entrate, budget e report"}>
                                {reversed.get(m.id) ? "stornato" : "non conta"}
                              </span>
                            )}
                            {tagsOf(m).filter((t) => !isExcludeTag(t)).map((t) => (
                              <span key={t} className="tx-tag tx-label"><Icon name="tag" size={12} /> {t}</span>
                            ))}
                          </span>
                          <span className="tx-meta">
                            {/* Il conto solo se ce n'è più di uno: altrimenti ripete la stessa cosa su ogni riga */}
                            {accounts.length > 1 ? accountLabel(m.account) : !(m.kind === "out" && m.currency === "EUR") ? (m.kind === "invest" ? "Messo da parte" : m.cash ? "Prelievo" : m.kind === "internal" ? "Giroconto" : m.amount > 0 ? "Entrata" : "Uscita") : null}
                            {m.kind === "out" && m.currency === "EUR" && (
                              <>
                                {accounts.length > 1 && " · "}
                                <Link
                                  className="tx-cat"
                                  href={`/categorie?p=${encodeURIComponent(m.party)}`}
                                  title="Cambia categoria"
                                  style={{ "--cat": `var(--c${CATEGORIES[categorize(m, cat)].color})` } as CSSProperties}
                                >
                                  {CATEGORIES[categorize(m, cat)].label}
                                </Link>
                              </>
                            )}
                          </span>
                          <span className={`tx-amount${m.amount > 0 ? " in" : ""}`}>{m.amount > 0 ? "+" : ""}{eur(m.amount)}</span>
                        </summary>
                        <MoveInfoList receipt={receipts.get(m.id) ?? null} m={m} tags={tagsOf(m)} oneOff={oneOffTags} credits={credits.filter((c) => c.moveId === m.id)} back={`${href(f, { n: shown > PAGE ? String(shown) : "", aperto: m.id })}#mv-${m.id.replace(/[^\w-]/g, "_")}`} />
                      </details>
                    ))}
                  </div>
                </section>
              );
            })}
            </div>
          )}

          {found.length > shown && (
            <p className="tx-more">
              <Link className="btn" href={href(f, { n: String(shown + PAGE) })}>
                Mostra altri {Math.min(PAGE, found.length - shown)}
              </Link>
            </p>
          )}

          {oldest && (
            <p className="chart-note">
              Storico dal <strong>{new Date(`${oldest}T00:00:00Z`).toLocaleDateString("it-IT", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}</strong>
              {!f.storico && historyMonths >= 12 && <> · <Link href={href({ ...f, storico: "1" })}>anche gli anni prima</Link></>}
              {historyMonths >= 1 ? `, circa ${historyMonths} ${historyMonths === 1 ? "mese" : "mesi"}` : ""}.
              {historyMonths < 6 && (
                <> Per averne fino a 12, <Link href="/connect">ricollega la banca</Link>: subito dopo il collegamento Saldi le chiede tutto lo storico che concede e lo tiene.</>
              )}{" "}
              <Link href="/scontrini">Scontrini e garanzie</Link>. Per gli anni prima <Link href="/importa">carica un estratto conto</Link>.
            </p>
          )}
        </>
      )}
      {opened && <ScrollIntoView id={`mv-${opened.replace(/[^\w-]/g, "_")}`} />}
      {data && all.length === 0 && data.errors.length === 0 && <p className="chart-note">Nessun movimento negli ultimi mesi.</p>}
    </main>
  );
}
