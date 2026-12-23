import Link from "next/link";
import { Nav } from "@/app/nav";
import { dataKey, hasStore } from "@/lib/store";
import { findMovement, loadMovements } from "@/lib/transactions";
import { listReceipts } from "@/lib/receipt-store";
import { LEGAL_WARRANTY_MONTHS, receiptsByMove, type Receipt } from "@/lib/receipts";
import { displayParty } from "@/lib/party";
import { todayRome } from "@/lib/history";
import type { Movement } from "@/lib/flows";
import { PhotoField } from "./photo-field";

export const dynamic = "force-dynamic";

const eur = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" }).format(n);
const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("it-IT", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const photoUrl = (r: Receipt) => `/api/receipts/${r.id}?v=${encodeURIComponent(r.updatedAt)}`;
const monthsBetween = (a: string, b: string) => (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7));
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);

/** Gli scontrini attaccati alle spese, con garanzia e reso. Si aggiungono aprendo un movimento. */
export default async function ReceiptsPage({ searchParams }: PageProps<"/scontrini">) {
  const sp = await searchParams;
  const str = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  let error = str("error").slice(0, 160) || null;
  let list: Receipt[] = [];
  let m: Movement | null = null;
  let orphan: Receipt | null = null;
  if (hasStore()) {
    try {
      [list, m] = await Promise.all([listReceipts(), str("m") ? findMovement(str("m").slice(0, 200)) : null]);
      const known = str("m") && !m ? list.find((r) => r.moveId === str("m")) : undefined;
      if (known) {
        // La banca può aver cambiato id alla spesa: si ritrova dall'impronta
        const { moves } = await loadMovements(null);
        const at = [...receiptsByMove(moves, list)].find(([, r]) => r.id === known.id)?.[0];
        m = moves.find((x) => x.id === at) ?? null;
        if (!m) orphan = known;
      }
      if (str("m") && !orphan && (!m || m.amount >= 0)) error ??= "Spesa non trovata: riaprila da Movimenti";
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
  }
  const today = todayRome();
  const spend = m && m.amount < 0 ? m : null;
  const mine = spend ? receiptsByMove([spend], list).get(spend.id) ?? null : null;

  return (
    <main className="container">
      <Nav current="/scontrini" />
      <h1 className="page-title">Scontrini e garanzie</h1>
      <p className="page-lead">La foto resta attaccata alla spesa, e prima che finiscano reso e garanzia ti avviso. Per aggiungerne uno apri la spesa in <Link href="/movimenti">Movimenti</Link>.</p>

      {error && <div className="notice error">{error}</div>}
      {str("ok") === "1" && <div className="notice ok">Salvato. I promemoria sono in <Link href="/scadenze">Scadenze</Link>.</div>}
      {str("ok") === "tolto" && <div className="notice ok">Tolto, con la foto e i promemoria.</div>}

      {spend && (
        <section className="card form-grid" aria-labelledby="receipt-title">
          <h2 className="form-title" id="receipt-title">{displayParty(spend.party)}, <span className="amount">{eur(-spend.amount)}</span></h2>
          <form className="form-grid" method="post" action="/api/receipts">
            <input type="hidden" name="moveId" value={spend.id} />
            <PhotoField current={mine?.photo ? photoUrl(mine) : null} />
            <label>
              Cosa hai comprato
              <input name="what" maxLength={60} placeholder="es. Televisore" defaultValue={mine?.what ?? ""} />
            </label>
            <label>
              Garanzia, in mesi
              <input name="warranty" type="number" inputMode="numeric" min={0} max={240} placeholder="nessun promemoria" defaultValue={mine ? (mine.warrantyUntil ? monthsBetween(mine.date, mine.warrantyUntil) : "") : LEGAL_WARRANTY_MONTHS} />
            </label>
            <label>
              Reso, in giorni
              <input name="return" type="number" inputMode="numeric" min={0} max={365} placeholder="es. 14 o 30" defaultValue={mine?.returnUntil ? daysBetween(mine.date, mine.returnUntil) : ""} />
            </label>
            <p className="form-hint">
              Contano dal {day(spend.date)}. La garanzia legale per chi compra da privato dura {LEGAL_WARRANTY_MONTHS} mesi. La foto viene rimpicciolita{dataKey() ? " e salvata cifrata" : ""}, senza la posizione. Le foto non entrano nel file di backup.
            </p>
            <button className="btn btn-primary" type="submit">Salva</button>
          </form>
          {mine && (
            <form className="form-grid" method="post" action="/api/receipts">
              <input type="hidden" name="id" value={mine.id} />
              <button className="btn btn-ghost danger" type="submit" name="action" value="delete">Togli lo scontrino</button>
            </form>
          )}
        </section>
      )}

      {orphan && (
        <section className="card form-grid">
          <h2 className="form-title">{orphan.what ?? orphan.shop}, <span className="amount">{eur(orphan.amount)}</span></h2>
          <p className="form-hint">La spesa del {day(orphan.date)} non è più tra i movimenti letti: lo scontrino resta qui.</p>
          {/* eslint-disable-next-line @next/next/no-img-element -- foto privata, già piccola: niente ottimizzatore di immagini */}
          {orphan.photo && <img className="receipt-img" src={photoUrl(orphan)} alt="Foto dello scontrino" />}
          <form method="post" action="/api/receipts">
            <input type="hidden" name="id" value={orphan.id} />
            <button className="btn btn-ghost danger" type="submit" name="action" value="delete">Togli lo scontrino</button>
          </form>
        </section>
      )}

      {!spend && list.length === 0 && (
        <div className="card empty">
          <p>Nessuno scontrino. Apri una spesa e tocca “Aggiungi scontrino o garanzia”.</p>
          <Link className="btn btn-primary" href="/movimenti?tipo=out">Scegli una spesa</Link>
        </div>
      )}
      {!spend && list.length > 0 && (
        <section className="card receipt-list" aria-label="Scontrini">
          {list.map((r) => (
            <div key={r.id} className="receipt-row">
              {r.photo ? (
                <a className="receipt-thumb" href={photoUrl(r)} target="_blank" rel="noopener noreferrer" aria-label={`Apri la foto di ${r.what ?? r.shop}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- foto privata, già piccola: niente ottimizzatore di immagini */}
                  <img src={photoUrl(r)} alt="" loading="lazy" />
                </a>
              ) : <span className="receipt-thumb" aria-hidden />}
              <Link className="rec-main receipt-link" href={`/scontrini?m=${encodeURIComponent(r.moveId)}`}>
                <span className="tx-party">{r.what ?? r.shop}</span>
                <span className="rec-meta">{r.what ? `${r.shop}, ` : ""}{day(r.date)}</span>
                <span className="rec-meta">
                  {[
                    r.returnUntil && r.returnUntil >= today ? `reso fino al ${day(r.returnUntil)}` : null,
                    r.warrantyUntil ? (r.warrantyUntil >= today ? `garanzia fino al ${day(r.warrantyUntil)}` : "garanzia finita") : null,
                  ].filter(Boolean).join(" · ")}
                </span>
              </Link>
              <span className="cat-amt">{eur(r.amount)}</span>
            </div>
          ))}
        </section>
      )}
    </main>
  );
}
