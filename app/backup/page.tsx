import { Nav } from "@/app/nav";
import { canMigrate, lastMigration } from "@/lib/migrate";
import { postgres } from "@/lib/store";

export const dynamic = "force-dynamic";

/** Scarica tutti i dati di Saldi in un file JSON e, se serve, li rimette da quel file. */
export default async function BackupPage({ searchParams }: PageProps<"/backup">) {
  const sp = await searchParams;
  const error = typeof sp.error === "string" ? sp.error : null;
  const restored = typeof sp.restored === "string" ? sp.restored : null;
  const migrated = typeof sp.migrated === "string" ? sp.migrated : null;
  const onPostgres = postgres() !== null;
  const migration = canMigrate() ? { last: await lastMigration() } : null;

  return (
    <main className="container">
      <Nav current="/backup" />
      <h1 className="page-title">Backup</h1>
      <p className="page-lead">Conti manuali, buoni, carte, debiti, categorie, storico e banche collegate stanno solo nel database{onPostgres ? " Postgres" : ""}: tienine una copia.</p>
      {error && <div className="notice error">{error}</div>}
      {restored && <div className="notice">Ripristino completato: {restored} voci riscritte.</div>}
      {migrated && (
        <div className="notice ok">
          Copia completata: {migrated} voci passate da Redis a Postgres. Controlla che ci sia tutto, poi puoi scollegare Upstash dal progetto.
        </div>
      )}

      {migration && (
        <section className="card chart-card">
          <div className="chart-title">Copia i dati da Redis</div>
          <form method="post" action="/api/backup/migrate">
            <p className="chart-note">
              Saldi ora salva su Postgres. Questo copia tutto quello che c’era su Upstash Redis (Redis resta com’è). Le voci presenti in
              entrambi prendono il valore di Redis.
              {migration.last && <> Ultima copia: {new Date(migration.last.at).toLocaleString("it-IT", { timeZone: "Europe/Rome" })}, {migration.last.keys} voci.</>}
            </p>
            <p className="chart-note">
              <label className="check-line">
                <input type="checkbox" name="confirm" required />{" "}
                {migration.last ? "Ho capito: quello che ho cambiato dopo l’ultima copia viene sostituito dai dati di Redis." : "Copia i dati da Redis a Postgres."}
              </label>
            </p>
            <button className="btn btn-primary" type="submit">Copia da Redis</button>
          </form>
        </section>
      )}

      <section className="card chart-card">
        <div className="chart-title">Scarica</div>
        <p className="chart-note">Un file JSON con tutti i dati. Contiene anche le sessioni delle banche: tienilo in un posto sicuro.</p>
        <a className="btn btn-primary" href="/api/backup" download>Scarica il backup</a>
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
