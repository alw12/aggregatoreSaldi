import Link from "next/link";
import { AddFold } from "@/app/add-fold";
import { Nav } from "@/app/nav";
import { listManualAccounts, type ManualAccount } from "@/lib/manual";
import { listAccountPrefs } from "@/lib/account-prefs";
import { accountHref, orderBanks, orderManual, type AccountPrefs } from "@/lib/accounts";
import { loadDashboard, type BankView } from "@/lib/data";

export const dynamic = "force-dynamic";

const fmt = (n: number, currency: string) => new Intl.NumberFormat("it-IT", { style: "currency", currency, useGrouping: "always" }).format(n);
const when = (iso: string) =>
  new Intl.DateTimeFormat("it-IT", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Rome" }).format(new Date(iso));

export default async function ManualAccountsPage({ searchParams }: PageProps<"/conti">) {
  const sp = await searchParams;
  const error = typeof sp.error === "string" ? sp.error : null;
  const editId = typeof sp.edit === "string" ? sp.edit : null;

  let accounts: ManualAccount[] = [];
  let loadError: string | null = null;
  let banks: BankView[] = [];
  let prefs: AccountPrefs = {};
  try {
    [accounts, prefs, banks] = await Promise.all([listManualAccounts(), listAccountPrefs(), loadDashboard({}, { cacheOnly: true })]);
    accounts = orderManual(accounts, prefs);
    banks = orderBanks(banks);
  } catch (e) {
    loadError = e instanceof Error ? e.message : String(e);
  }
  const editing = editId ? accounts.find((a) => a.id === editId) ?? null : null;

  // Come in Panoramica: le banche nel loro ordine, poi i conti manuali
  const linked = banks.flatMap((b) => b.accounts.map((a) => ({ id: a.uid, name: a.nick ?? a.label, where: b.bank, hidden: !!a.hidden, amount: a.amount, currency: a.currency })));
  const own = accounts.map((a) => ({ id: `m:${a.id}`, name: a.name, where: "Conto manuale", hidden: !!prefs[`m:${a.id}`]?.hidden, amount: a.amount as number | null, currency: a.currency }));

  return (
    <main className="container">
      <Nav current="/conti" />
      <h1 className="page-title">Conti</h1>

      {error && <div className="notice error">{error}</div>}
      {loadError && <div className="notice error">{loadError}</div>}

      <section className="card bank">
        <div className="bank-head">
          <div className="bank-name">Conti manuali</div>
        </div>
        {accounts.length === 0 && <p className="bank-meta">Nessun conto manuale. Aggiungi il primo qui sotto.</p>}
        {accounts.map((a) => (
          <div key={a.id} className="account">
            <div>
              <Link className="account-label" href={accountHref(`m:${a.id}`)}>{a.name}</Link>
              <div className="account-iban">Aggiornato {when(a.updatedAt)}</div>
            </div>
            <div style={{ textAlign: "right" }}>
              <div className={`amount${a.amount < 0 ? " neg" : ""}`}>{fmt(a.amount, a.currency)}</div>
              <div className="row-actions">
                <Link className="btn btn-ghost" href={`/conti?edit=${a.id}#modulo`}>Modifica</Link>
                <form method="post" action="/api/accounts" style={{ display: "inline" }}>
                  <input type="hidden" name="action" value="delete" />
                  <input type="hidden" name="id" value={a.id} />
                  <button className="btn btn-ghost danger" type="submit">Elimina</button>
                </form>
              </div>
            </div>
          </div>
        ))}
      </section>

      <AddFold title={editing ? `Modifica ${editing.name}` : "Aggiungi conto"} open={!!editing || accounts.length === 0}>
        <form key={editing?.id ?? "new"} className="form-grid" method="post" action="/api/accounts">
          <p className="form-hint">
            Per conti che non si collegano via open banking (contanti, banche non supportate). Il saldo entra nella
            liquidità; poi puoi aggiornarlo al volo dalla dashboard.
          </p>
          {editing && <input type="hidden" name="id" value={editing.id} />}
          <label>
            Nome
            <input name="name" required placeholder="es. Contanti" defaultValue={editing?.name} />
          </label>
          <label>
            Saldo
            <input name="amount" required inputMode="decimal" placeholder="es. 1.250,00" defaultValue={editing ? String(editing.amount).replace(".", ",") : undefined} />
          </label>
          <label>
            Valuta
            <input name="currency" maxLength={3} placeholder="EUR" autoCapitalize="characters" defaultValue={editing?.currency ?? "EUR"} />
          </label>
          <button className="btn btn-primary" type="submit">Salva</button>
          {editing && <Link className="btn btn-ghost" href="/conti">Annulla</Link>}
        </form>
      </AddFold>

      {linked.length + own.length > 1 && (
        <section className="card bank" id="ordine">
          <div className="bank-head">
            <div className="bank-name">Ordine in Panoramica</div>
          </div>
          <p className="chart-note">I conti della stessa banca stanno insieme. Nome, soglia e visibilità si cambiano dalla scheda del conto.</p>
          {[linked, own].map((list) =>
            list.map((a, i) => (
              <div key={a.id} className="account">
                <div className="acct-order-name">
                  <Link className="account-label" href={accountHref(a.id)}>{a.name}</Link>
                  <div className="account-iban">
                    {a.where}
                    {a.hidden && " · nascosto"}
                  </div>
                </div>
                <div className="acct-order">
                  <div className="amount">{a.amount === null ? "—" : fmt(a.amount, a.currency)}</div>
                  <form method="post" action="/api/accounts/prefs">
                    <input type="hidden" name="id" value={a.id} />
                    {a.hidden && <button className="btn btn-ghost" type="submit" name="action" value="show">Mostra</button>}
                    <button className="btn btn-ghost acct-arrow" type="submit" name="action" value="up" disabled={i === 0} aria-label={`Sposta su ${a.name}`}>↑</button>
                    <button className="btn btn-ghost acct-arrow" type="submit" name="action" value="down" disabled={i === list.length - 1} aria-label={`Sposta giù ${a.name}`}>↓</button>
                  </form>
                </div>
              </div>
            )),
          )}
        </section>
      )}
    </main>
  );
}
