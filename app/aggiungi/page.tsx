import Link from "next/link";
import { Nav } from "@/app/nav";
import { hasStore } from "@/lib/store";
import { listManualAccounts, type ManualAccount } from "@/lib/manual";
import { getManualMove, type ManualMove } from "@/lib/manual-moves";
import { getAtm } from "@/lib/withdrawal-store";
import { looksLikeCash } from "@/lib/withdrawals";
import { listCustomCategories } from "@/lib/cat-store";
import { CATEGORIES, type CategoryKey } from "@/lib/categories";
import { todayRome } from "@/lib/history";

export const dynamic = "force-dynamic";

const fmt = (n: number, currency: string) => new Intl.NumberFormat("it-IT", { style: "currency", currency, useGrouping: "always" }).format(n);

/** Una spesa in contanti in pochi secondi. È anche la scorciatoia sull'icona dell'app. */
export default async function AddMovePage({ searchParams }: PageProps<"/aggiungi">) {
  const sp = await searchParams;
  const str = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  let error = str("error").slice(0, 160) || null;
  let accounts: ManualAccount[] = [];
  let added: ManualMove | null = null;
  let cash = "";
  if (hasStore()) {
    try {
      const [list, atm, m] = await Promise.all([listManualAccounts(), getAtm(), str("ok") ? getManualMove(str("ok")) : null, listCustomCategories().catch(() => null)]);
      accounts = list;
      added = m;
      cash = list.find((a) => a.id === atm?.account)?.id ?? list.find((a) => looksLikeCash(a.name))?.id ?? "";
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
  }
  const account = str("conto") === "nessuno" ? "" : str("conto") || cash;
  const balance = added?.balanceOf ? accounts.find((a) => a.id === added!.balanceOf) : null;

  return (
    <main className="container">
      <Nav current="/aggiungi" />
      <h1 className="page-title">Aggiungi spesa</h1>
      <p className="page-lead">Per i contanti e i conti che Saldi non legge. Quelle con la carta di un conto collegato arrivano da sole: scritte qui conterebbero due volte.</p>

      {error && <div className="notice error">{error}</div>}
      {str("ok") === "annullata" && <div className="notice ok">Annullata, il saldo è tornato com’era.</div>}
      {added && (
        <div className="notice ok add-done">
          <span>
            {added.party}, <span className="amount">{fmt(added.amount, added.currency)}</span>: salvata.
            {balance && <> {balance.name}: <span className="amount">{fmt(balance.amount, balance.currency)}</span>.</>}
          </span>
          <form method="post" action="/api/movements/manual">
            <input type="hidden" name="id" value={added.id} />
            <button className="btn btn-ghost" type="submit" name="action" value="undo">Annulla</button>
          </form>
        </div>
      )}

      <form className="card form-grid" method="post" action="/api/movements/manual" key={str("ok")}>
        {str("doppio") === "1" && <input type="hidden" name="twice" value="1" />}
        <label>
          Quanto
          <input className="add-amount" name="amount" required inputMode="decimal" autoComplete="off" autoFocus placeholder="0,00" defaultValue={str("importo")} />
        </label>
        <label>
          Dove o da chi
          <input name="party" required maxLength={80} placeholder="es. Mercato" defaultValue={str("dove")} />
        </label>
        <label>
          Quando
          <input name="date" type="date" required max={todayRome()} defaultValue={str("data") || todayRome()} />
        </label>
        <label>
          Da quale conto
          <select name="account" defaultValue={account}>
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            <option value="">Nessuno: conta solo la spesa</option>
          </select>
        </label>
        <label>
          Categoria
          <select name="category" defaultValue={str("cat")}>
            <option value="">Dal nome</option>
            {(Object.keys(CATEGORIES) as CategoryKey[]).map((k) => <option key={k} value={k}>{CATEGORIES[k].label}</option>)}
          </select>
        </label>
        <label>
          Tipo
          <select name="kind" defaultValue={str("tipo") || "out"}>
            <option value="out">Spesa</option>
            <option value="in">Entrata</option>
          </select>
        </label>
        <label>
          Nota (facoltativo)
          <input name="note" maxLength={140} defaultValue={str("nota")} />
        </label>
        <button className="btn btn-primary" type="submit">Salva</button>
      </form>
      <p className="chart-note"><Link href="/movimenti">Tutti i movimenti</Link></p>
    </main>
  );
}
