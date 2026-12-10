import { Nav } from "@/app/nav";
import { listPasskeys } from "@/lib/passkey";
import { PasskeyRegister } from "./passkey-register";

export const dynamic = "force-dynamic";

const when = (iso: string) => new Date(iso).toLocaleDateString("it-IT", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Rome" });

/** Passkey del proprietario: entri con impronta, volto o PIN del dispositivo. La password resta valida. */
export default async function AccessPage() {
  const passkeys = await listPasskeys();
  return (
    <main className="container">
      <Nav current="/accesso" />
      <h1 className="page-title">Accesso</h1>
      <p className="page-lead">
        Con una passkey entri con l’impronta, il volto o il PIN del dispositivo, senza scrivere la password. Vale solo su questo indirizzo e solo per te: il
        bot continua a entrare con la sua password.
      </p>

      <section className="card chart-card">
        <div className="chart-title">Le tue passkey</div>
        {passkeys.length ? (
          passkeys.map((p) => (
            <div key={p.id} className="account">
              <div>
                <div className="account-label">{p.name}</div>
                <div className="account-iban">
                  Aggiunta il {when(p.createdAt)} · {p.lastUsedAt ? `ultimo accesso il ${when(p.lastUsedAt)}` : "mai usata"}
                </div>
              </div>
              <form method="post" action="/api/passkey">
                <input type="hidden" name="action" value="delete" />
                <input type="hidden" name="id" value={p.id} />
                <button className="btn btn-ghost danger" type="submit">Togli</button>
              </form>
            </div>
          ))
        ) : (
          <p className="chart-note">Nessuna passkey: per ora entri solo con la password.</p>
        )}
      </section>

      <section className="card chart-card">
        <div className="chart-title">Aggiungi</div>
        <p className="chart-note">Toglierla da qui non la cancella dal dispositivo: smette solo di aprire Saldi.</p>
        <PasskeyRegister />
      </section>
    </main>
  );
}
