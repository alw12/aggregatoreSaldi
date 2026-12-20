import { Nav } from "@/app/nav";
import { fullName, initials } from "@/lib/profile";
import { getProfile } from "@/lib/profile-store";
import { PhotoInput } from "./photo-input";

export const dynamic = "force-dynamic";

/** Chi sei: nome, cognome, lavoro e foto del profilo, che compare anche in testata. */
export default async function ProfilePage({ searchParams }: PageProps<"/profilo">) {
  const sp = await searchParams;
  const error = typeof sp.error === "string" ? sp.error : null;
  const saved = sp.saved === "1";
  const p = await getProfile();
  const photo = p?.photoAt ? `/api/profile/photo?v=${encodeURIComponent(p.photoAt)}` : null;
  const name = fullName(p);

  return (
    <main className="container">
      <Nav current="/profilo" />
      <h1 className="page-title">Profilo</h1>
      <p className="page-lead">Chi sei: il nome compare in testata insieme alla foto. Restano solo nel database di Saldi, cifrati come gli altri dati.</p>
      {error && <div className="notice error">{error}</div>}
      {saved && <div className="notice ok">Profilo salvato.</div>}

      {(name || p?.job) && (
        <section className="card chart-card profile-card">
          <span className="avatar avatar-lg" aria-hidden>
            {photo ? (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element -- foto privata, già piccola: niente ottimizzatore di immagini */}
                <img src={photo} alt="" width={96} height={96} />
              </>
            ) : (
              initials(p) || "?"
            )}
          </span>
          <div>
            <div className="profile-name">{name || "Senza nome"}</div>
            {p?.job && <div className="chart-note">{p.job}</div>}
          </div>
        </section>
      )}

      <section className="card chart-card">
        <div className="chart-title">{name ? "Modifica" : "Chi sei"}</div>
        <form className="form-grid" method="post" action="/api/profile">
          <PhotoInput current={photo} initials={initials(p)} />
          {photo && (
            <label className="check">
              <input type="checkbox" name="removePhoto" /> Togli la foto
            </label>
          )}
          <label>
            Nome
            <input name="firstName" maxLength={60} autoComplete="given-name" defaultValue={p?.firstName} />
          </label>
          <label>
            Cognome
            <input name="lastName" maxLength={60} autoComplete="family-name" defaultValue={p?.lastName} />
          </label>
          <label>
            Lavoro
            <input name="job" maxLength={100} autoComplete="organization-title" placeholder="es. Impiegato in banca" defaultValue={p?.job} />
          </label>
          <button className="btn btn-primary" type="submit">Salva</button>
        </form>
      </section>
    </main>
  );
}
