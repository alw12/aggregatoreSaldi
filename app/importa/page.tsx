import Link from "next/link";
import { Nav } from "@/app/nav";
import { hasStore, listSessions } from "@/lib/store";
import { listManualAccounts } from "@/lib/manual";
import { getDraft, listImports, type Draft, type ImportInfo } from "@/lib/import-store";
import { newOnly, toImported } from "@/lib/import-moves";
import { loadMovements, withOlder } from "@/lib/transactions";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const fmt = (n: number, currency = "EUR") => new Intl.NumberFormat("it-IT", { style: "currency", currency, useGrouping: "always" }).format(n);
const day = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("it-IT", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const count = (n: number) => `${n} ${n === 1 ? "movimento" : "movimenti"}`;

/** Movimenti degli anni passati dai file che si scaricano dal sito della banca: si controllano prima di salvarli. */
export default async function ImportPage({ searchParams }: PageProps<"/importa">) {
  const sp = await searchParams;
  const str = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  let error = str("error") || null;
  let accounts: string[] = [];
  let imports: ImportInfo[] = [];
  let draft: Draft | null = null;
  let fresh = 0;
  if (hasStore()) {
    try {
      const [sessions, manual, list, d] = await Promise.all([listSessions(), listManualAccounts(), listImports(), str("bozza") ? getDraft(str("bozza")) : null]);
      accounts = [...new Set([...sessions.flatMap((s) => s.accounts.map((a) => `${s.aspsp.name}, ${a.label}`)), ...manual.map((a) => a.name)])];
      imports = list;
      draft = d;
      if (str("bozza") && !d) error = "Il file caricato è scaduto: ricaricalo";
      if (d) {
        const mine = (await withOlder((await loadMovements(null)).moves)).filter((m) => m.account === d.account);
        const have = new Set(mine.map((m) => m.id));
        fresh = newOnly(mine.filter((m) => !m.imported), toImported(d.statement.rows, d.account)).filter((m) => !have.has(m.id)).length;
      }
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
  }
  const saved = imports.find((i) => i.id === str("ok"));
  const rows = draft?.statement.rows ?? [];
  const dates = rows.map((r) => r.date).sort();
  const out = rows.filter((r) => r.amount < 0);
  const eur = rows.filter((r) => r.currency === "EUR");
  const noOut = rows.length > 3 && out.length === 0;

  return (
    <main className="container">
      <Nav current="/importa" />
      <h1 className="page-title">Importa estratto conto</h1>
      <p className="page-lead">Le banche danno a Saldi solo gli ultimi mesi. Dal loro sito puoi scaricare gli anni prima e caricarli qui, per confronti e “Il tuo anno” completi.</p>

      {error && <div className="notice error">{error}</div>}
      {saved && (
        <div className="notice ok">
          File salvato: {count(saved.count)}, dal {day(saved.from)} al {day(saved.to)}. Quelli nuovi li trovi in <Link href="/movimenti?storico=1">Movimenti</Link> e in <Link href="/anno">Il tuo anno</Link>.
        </div>
      )}
      {str("ok") === "tolto" && <div className="notice ok">Importazione annullata.</div>}

      {draft ? (
        <section className="card slip-card" aria-labelledby="draft-title">
          <div className="slip-head">
            <div>
              <h2 className="slip-title" id="draft-title">Controlla prima di salvare</h2>
              <p className="slip-sub">{draft.file} · {draft.account}</p>
            </div>
          </div>
          <dl className="slip-stats">
            <div><dt>Nuovi</dt><dd>{fresh}</dd><span>su {rows.length} nel file: per il resto valgono i movimenti già letti dalla banca</span></div>
            <div><dt>Periodo</dt><dd>{day(dates[0])}</dd><span>fino al {day(dates.at(-1)!)}</span></div>
            <div><dt>Entrate</dt><dd>{fmt(eur.filter((r) => r.amount > 0).reduce((t, r) => t + r.amount, 0))}</dd></div>
            <div><dt>Uscite</dt><dd>{fmt(-eur.filter((r) => r.amount < 0).reduce((t, r) => t + r.amount, 0))}</dd></div>
          </dl>
          <dl className="slip-rows">
            {rows.slice(0, 6).map((r, i) => (
              <div key={i}>
                <dt className="import-row">{r.party}<small>{day(r.date)}</small></dt>
                <dd>{r.amount > 0 ? "+" : ""}{fmt(r.amount, r.currency)}</dd>
              </div>
            ))}
          </dl>
          <p className="chart-note" style={{ margin: 0 }}>
            Colonne lette: {draft.statement.columns.data}, {draft.statement.columns.importo}, {draft.statement.columns.descrizione}.
            {draft.statement.skipped > 0 && ` ${draft.statement.skipped} ${draft.statement.skipped === 1 ? "riga saltata" : "righe saltate"} (senza data, senza importo o non contabilizzate).`}
          </p>
          {noOut && <div className="notice" style={{ margin: 0 }}>Nel file non c’è nessuna uscita. Se queste sono spese, salvale con il segno invertito.</div>}
          <form className="import-acts" method="post" action="/api/import">
            <input type="hidden" name="id" value={str("bozza")} />
            <input type="hidden" name="action" value="confirm" />
            <button className={`btn ${noOut ? "btn-ghost" : "btn-primary"}`} type="submit">Salva</button>
            {noOut && <button className="btn btn-primary" type="submit" name="flip" value="1">Sono spese: inverti e salva</button>}
          </form>
          <form method="post" action="/api/import">
            <input type="hidden" name="id" value={str("bozza")} />
            <button className="btn btn-ghost" type="submit" name="action" value="discard">Lascia perdere</button>
          </form>
        </section>
      ) : (
        <form className="card form-grid" method="post" action="/api/import" encType="multipart/form-data">
          <input type="hidden" name="action" value="upload" />
          <label>
            Di che conto è
            <select name="account" required defaultValue="">
              <option value="" disabled>Scegli il conto</option>
              {accounts.map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
          </label>
          <label>
            File della banca, CSV o Excel (.xlsx)
            <input type="file" name="file" required accept=".csv,.txt,.tsv,.xlsx,.xls,text/csv" />
          </label>
          <p className="form-hint">Sul sito della banca cerca “Esporta” o “Scarica movimenti”. Prima di salvare vedi cosa ho letto. I saldi dei conti non cambiano.</p>
          <button className="btn btn-primary" type="submit">Leggi il file</button>
          {accounts.length === 0 && <p className="form-hint">Prima serve un conto: <Link href="/connect">collega una banca</Link> o <Link href="/conti">aggiungilo a mano</Link>.</p>}
        </form>
      )}

      {imports.length > 0 && !draft && (
        <section className="card slip-card" aria-labelledby="imports-title">
          <h2 className="slip-title" id="imports-title">File caricati</h2>
          <dl className="slip-rows">
            {imports.map((i) => (
              <div key={i.id}>
                <dt className="import-row">{i.file}<small>{i.account} · {count(i.count)}, {day(i.from)} – {day(i.to)}</small></dt>
                <dd>
                  <form method="post" action="/api/import">
                    <input type="hidden" name="id" value={i.id} />
                    <button className="btn btn-ghost danger" type="submit" name="action" value="undo" aria-label={`Annulla l’importazione di ${i.file}`}>Annulla</button>
                  </form>
                </dd>
              </div>
            ))}
          </dl>
        </section>
      )}
    </main>
  );
}
