import { Nav } from "@/app/nav";

export const dynamic = "force-dynamic";

/** Scarica tutti i dati di Saldi in un file JSON e, se serve, li rimette da quel file. */
export default async function BackupPage({ searchParams }: PageProps<"/backup">) {
  const sp = await searchParams;
  const error = typeof sp.error === "string" ? sp.error : null;
  const restored = typeof sp.restored === "string" ? sp.restored : null;

  return (
    <main className="container">
      <Nav current="/backup" />
      <h1 className="page-title">Backup</h1>
      <p className="page-lead">Conti manuali, buoni, carte, debiti, categorie, storico e banche collegate stanno solo su Redis: tienine una copia.</p>
      {error && <div className="notice error">{error}</div>}
      {restored && <div className="notice">Ripristino completato: {restored} voci riscritte.</div>}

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
