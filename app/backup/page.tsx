import { Nav } from "@/app/nav";
import { storageStatus } from "@/lib/kv-maintenance";

export const dynamic = "force-dynamic";

/** Scarica tutti i dati di Saldi in un file JSON e, se serve, li rimette da quel file. */
export default async function BackupPage({ searchParams }: PageProps<"/backup">) {
  const sp = await searchParams;
  const error = typeof sp.error === "string" ? sp.error : null;
  const restored = typeof sp.restored === "string" ? sp.restored : null;
  const reorganized = typeof sp.reorganized === "string" ? sp.reorganized : null;
  const removed = typeof sp.removed === "string" ? sp.removed : "0";
  const copied = typeof sp.copied === "string" ? sp.copied : null;
  const st = await storageStatus();
  const enc = st.encryption;
  const toDo = (enc.on && !enc.done) || st.misplaced > 0;
  const mb = (b: number) => `${(b / 1024 ** 2).toLocaleString("it-IT", { maximumFractionDigits: 1 })} MB`;

  return (
    <main className="container">
      <Nav current="/backup" />
      <h1 className="page-title">Backup</h1>
      <p className="page-lead">Conti manuali, buoni, carte, debiti, categorie, storico e banche collegate stanno solo nei database di Saldi: tienine una copia.</p>
      {error && <div className="notice error">{error}</div>}
      {restored && <div className="notice">Ripristino completato: {restored} voci riscritte.</div>}
      {reorganized && (
        <div className="notice ok">
          Fatto: {reorganized} voci riscritte{sp.encrypted === "1" ? " cifrate" : ""} nell’archivio giusto, {removed} copie vecchie cancellate.
        </div>
      )}

      {copied && (
        <div className="notice ok">Copia completata: {copied} voci passate dal database di prima a quello nuovo.</div>
      )}

      {st.previous && (
        <section className="card chart-card">
          <div className="chart-title">Database nuovo collegato</div>
          <p className="chart-note">
            Saldi ora usa il database {st.long?.region ? <>in <strong>{st.long.region}</strong></> : "nuovo"}; quello di prima
            {st.previous.region ? <> (<strong>{st.previous.region}</strong>)</> : ""} è ancora collegato.{" "}
            {st.previous.copied ? (
              <>
                Dati copiati il {new Date(st.previous.copied.at).toLocaleString("it-IT", { timeZone: "Europe/Rome" })} ({st.previous.copied.keys} voci):
                controlla che ci sia tutto, poi elimina il database di prima su Vercel.
              </>
            ) : (
              <>Copia i dati qui sotto, poi elimina il database di prima su Vercel.</>
            )}
          </p>
          <form method="post" action="/api/backup/copy-db">
            <p className="chart-note">
              Riscrive nel database nuovo ogni voce di quello di prima, così com’è (i dati cifrati restano cifrati). Le voci scritte solo nel nuovo restano.
            </p>
            <p className="chart-note">
              <label className="check-line">
                <input type="checkbox" name="confirm" required /> Copia i dati dal database di prima.
              </label>
            </p>
            <button className={st.previous.copied ? "btn" : "btn btn-primary"} type="submit">
              {st.previous.copied ? "Copia di nuovo" : "Copia i dati"}
            </button>
          </form>
        </section>
      )}

      <section className="card chart-card">
        <div className="chart-title">Dove e come sono salvati</div>
        <ul className="chart-note">
          <li>
            <strong>Cifratura:</strong>{" "}
            {enc.error ? (
              <span style={{ color: "var(--negative)" }}>{enc.error}</span>
            ) : enc.on ? (
              <>AES-256-GCM, chiave {enc.keyId}{enc.done ? ` · tutti i dati cifrati il ${new Date(enc.done.at).toLocaleDateString("it-IT", { timeZone: "Europe/Rome" })}` : " · ci sono ancora dati in chiaro: riorganizza"}</>
            ) : (
              <>non attiva. Aggiungi su Vercel la variabile <code>SALDI_DATA_KEY</code> (<code>openssl rand -base64 32</code>), rifai il deploy e riorganizza.</>
            )}
          </li>
          {st.long && (
            <li>
              <strong>Dati a lungo termine</strong> (conti, movimenti, impostazioni, storico): Postgres (Neon{st.long.region ? `, ${st.long.region}` : ""})
              {st.long.bytes !== null && <>, {mb(st.long.bytes)} su {mb(st.long.limit)}</>}
            </li>
          )}
          {st.short && (
            <li>
              <strong>Dati a breve termine</strong> (cache, lock, token, avvisi già mandati, grafico della giornata): Redis (Upstash)
              {st.short.keys !== null && <>, {st.short.keys} voci</>}
            </li>
          )}
          {st.misplaced > 0 && <li>{st.misplaced} voci sono ancora nell’archivio sbagliato (anche copie vecchie in chiaro).</li>}
        </ul>
        {toDo && (
          <form method="post" action="/api/backup/reorganize">
            <p className="chart-note">
              Riscrive ogni voce nell’archivio giusto{enc.on ? ", cifrata," : ""} e cancella le copie rimaste dall’altra parte. Prima scarica un backup.
            </p>
            <p className="chart-note">
              <label className="check-line">
                <input type="checkbox" name="confirm" required /> Ho scaricato il backup: riorganizza i dati.
              </label>
            </p>
            <button className="btn btn-primary" type="submit">Riorganizza{enc.on ? " e cifra" : ""}</button>
          </form>
        )}
      </section>

      <section className="card chart-card">
        <div className="chart-title">Scarica</div>
        <p className="chart-note">Un file JSON con tutti i dati, tranne le foto degli scontrini. Contiene anche le sessioni delle banche: tienilo in un posto sicuro, o scaricalo cifrato (si riapre solo con la stessa SALDI_DATA_KEY).</p>
        <a className="btn btn-primary" href="/api/backup" download>Scarica il backup</a>{" "}
        {enc.on && !enc.error && (
          <a className="btn" href="/api/backup?cifrato=1" download>Scarica cifrato</a>
        )}
      </section>

      <section className="card chart-card">
        <div className="chart-title">Ripristina</div>
        <form method="post" action="/api/backup" encType="multipart/form-data">
          <p className="chart-note">
            Riscrive ogni voce presente nel file com’era al momento del backup; quelle che il file non contiene restano come sono.
          </p>
          <input type="file" name="file" accept="application/json,.json" required aria-label="File di backup" />
          <p className="chart-note">
            <label className="check-line">
              <input type="checkbox" name="confirm" required /> Ho capito: i dati attuali delle voci nel file vengono sostituiti.
            </label>
          </p>
          <button className="btn" type="submit">Ripristina</button>
        </form>
      </section>
    </main>
  );
}
