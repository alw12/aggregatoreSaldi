import { headers } from "next/headers";
import { Nav } from "@/app/nav";
import { hasStore } from "@/lib/store";
import { listGrants, recentLog, type Grant, type LogEntry } from "@/lib/oauth";
import { resourceUrl } from "@/lib/oauth-core";
import { requestOrigin } from "@/lib/origin";
import { writeEnabled } from "@/lib/mcp-write-tools";
import { CopyField } from "./copy-field";

export const dynamic = "force-dynamic";

const when = (iso: string) =>
  new Intl.DateTimeFormat("it-IT", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Rome" }).format(new Date(iso));

/** Strumenti in parole semplici, per il registro. */
const TOOL_LABELS: Record<string, string> = {
  riepilogo: "Riepilogo",
  conti: "Conti e saldi",
  movimenti: "Movimenti",
  spese_per_categoria: "Spese per categoria",
  budget: "Budget",
  spese_ricorrenti: "Spese ricorrenti",
  report_mese: "Report del mese",
  flussi_mensili: "Entrate e uscite per mese",
  portafoglio: "Investimenti",
  debiti_e_carte: "Debiti e carte",
  beni: "Beni",
  pensione: "Pensione",
  stipendio: "Stipendio",
  storico_patrimonio: "Andamento del patrimonio",
  cose_strane: "Avvisi e spese strane",
  inflazione: "Inflazione",
  spese_730: "Spese 730",
  costo_auto: "Costo dell’auto",
  aggiungi_movimento: "Movimento scritto a mano",
  elimina_movimento: "Movimento a mano eliminato",
  etichetta_movimento: "Etichetta a un movimento",
  categoria_controparte: "Categoria di una controparte",
  aggiorna_conto_manuale: "Saldo di un conto manuale",
  salva_scadenza: "Scadenza salvata",
  chiudi_scadenza: "Scadenza fatta o eliminata",
  chiudi_spesa_fissa: "Spesa fissa chiusa o riaperta",
  salva_obiettivo: "Obiettivo salvato",
  elimina_obiettivo: "Obiettivo eliminato",
  registra_credito: "Credito registrato",
  aggiorna_credito: "Credito aggiornato",
  imposta_tetto_budget: "Tetto del budget",
  viaggio: "Modalità viaggio",
};

/** Cosa può cambiare Claude quando le modifiche sono accese. */
const WRITES = [
  "Movimenti scritti a mano (contanti, conti manuali)",
  "Etichette e categorie dei movimenti",
  "Scadenze e obiettivi di risparmio",
  "Soldi anticipati e rimborsi",
  "Tetti del budget e modalità viaggio",
  "Saldi dei conti inseriti a mano",
];

/** Collegare Claude ai propri dati: indirizzo del connettore, accessi attivi da revocare, ultime letture. */
export default async function ClaudePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const url = resourceUrl(requestOrigin(await headers()));
  let grants: Grant[] = [];
  let log: LogEntry[] = [];
  let write = false;
  let error: string | null = null;
  if (hasStore()) {
    try {
      [grants, log, write] = await Promise.all([listGrants(), recentLog(30), writeEnabled()]);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
  } else error = "Storage non configurato.";

  return (
    <main className="container">
      <Nav current="/claude" />
      <h1 className="page-title">Claude</h1>
      <p className="page-lead">
        Collega Saldi a Claude e fagli domande sui tuoi soldi dall’app Claude o da claude.ai, con l’abbonamento che hai già.{" "}
        {write
          ? "Claude può anche sistemare i tuoi dati di Saldi (scadenze, obiettivi, etichette…), ma non può mai spostare soldi né toccare le banche."
          : "Claude legge soltanto: non può spostare soldi né cambiare nulla."}
      </p>
      {error && <div className="notice error">{error}</div>}
      {sp.revocato && <div className="notice">Accesso revocato: Claude non può più leggere i dati con quel collegamento.</div>}
      {sp.modifiche === "on" && <div className="notice">Modifiche accese: Claude può cambiare i dati di Saldi quando glielo chiedi.</div>}
      {sp.modifiche === "off" && <div className="notice">Modifiche spente: Claude torna a leggere soltanto.</div>}

      <section className="card chart-card">
        <div className="chart-title">Collega Claude</div>
        <ol className="steps-list">
          <li>Su claude.ai apri <strong>Impostazioni → Connettori</strong> e scegli <strong>Aggiungi connettore personalizzato</strong>.</li>
          <li>
            Come nome scrivi <strong>Saldi</strong> e come indirizzo incolla:
            <CopyField value={url} />
          </li>
          <li>Premi <strong>Connetti</strong>: si apre Saldi, entri con la tua password e premi <strong>Consenti</strong>.</li>
          <li>In una chat attiva il connettore Saldi e chiedi, per esempio, “quanto ho speso in bollette questo mese?”.</li>
        </ol>
        <p className="chart-note" style={{ margin: "8px 0 0" }}>
          Il connettore vale anche nell’app Claude per telefono e computer. Usa i saldi già letti da Saldi: non interroga le banche.
        </p>
      </section>

      <section className="card chart-card">
        <div className="chart-title">Modifiche da Claude: {write ? "accese" : "spente"}</div>
        <p className="chart-note" style={{ margin: "8px 0 0" }}>
          {write ? "Quando glielo chiedi, Claude può cambiare:" : "Se le accendi, quando glielo chiedi Claude potrà cambiare:"}
        </p>
        <ul className="consent-list">
          {WRITES.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
        <p className="chart-note" style={{ margin: "8px 0 8px" }}>
          Mai spostare soldi né leggere le banche. Di norma Claude ti chiede il permesso prima di ogni modifica (lo puoi regolare nelle impostazioni del connettore su claude.ai) e ogni modifica finisce nel registro qui sotto.
          Se ti sembrava già collegato, riapri la chat perché veda gli strumenti nuovi.
        </p>
        <form method="post" action="/api/oauth/write">
          <input type="hidden" name="on" value={write ? "0" : "1"} />
          <button className={write ? "btn btn-ghost danger" : "btn btn-primary"} type="submit">
            {write ? "Spegni le modifiche" : "Accendi le modifiche"}
          </button>
        </form>
      </section>

      <h2 className="section-head">Accessi attivi</h2>
      {grants.length ? (
        <section className="card bank claude-list">
          {grants.map((g) => (
            <div key={g.id} className="account">
              <div>
                <div className="account-label">{g.clientName}</div>
                <div className="account-iban">
                  Autorizzato il {when(g.createdAt)} · {g.lastUsedAt ? `ultima lettura ${when(g.lastUsedAt)}` : "mai usato"}
                </div>
              </div>
              <form method="post" action="/api/oauth/grants">
                <input type="hidden" name="id" value={g.id} />
                <button className="btn btn-ghost danger" type="submit">Revoca</button>
              </form>
            </div>
          ))}
          {grants.length > 1 && (
            <form method="post" action="/api/oauth/grants" className="group-foot">
              <input type="hidden" name="id" value="*" />
              <button className="btn btn-ghost danger" type="submit">Revoca tutti</button>
            </form>
          )}
        </section>
      ) : (
        <p className="chart-note">Nessun accesso: Claude non può leggere i tuoi dati.</p>
      )}

      <h2 className="section-head">Ultime chiamate</h2>
      {log.length ? (
        <section className="card bank claude-list">
          {log.map((l, i) => (
            <div key={`${l.at}-${i}`} className="account">
              <div>
                <div className="account-label">{TOOL_LABELS[l.tool] ?? l.tool}</div>
                <div className="account-iban">{l.clientName}</div>
              </div>
              <div className="account-iban" style={{ textAlign: "right" }}>
                {when(l.at)}
                {!l.ok && <div className="err">non riuscita</div>}
              </div>
            </div>
          ))}
        </section>
      ) : (
        <p className="chart-note">Ancora nessuna chiamata.</p>
      )}
    </main>
  );
}
