import Link from "next/link";
import { headers } from "next/headers";
import { Nav } from "@/app/nav";
import { CountUp } from "@/app/count-up";
import { Icon } from "@/app/icons";
import { psuHeadersFrom } from "@/lib/data";
import { hasStore, listSessions } from "@/lib/store";
import { loadMovements } from "@/lib/transactions";
import { bankCosts, type BankCosts } from "@/lib/bank-costs";
import { todayRome } from "@/lib/history";

export const dynamic = "force-dynamic";

const eur = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" }).format(n);
const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("it-IT", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** Quanto ti costano i conti: canoni, commissioni, bolli e prelievi, per banca e voce, con cosa spostare dove. */
export default async function BankCostsPage() {
  const today = todayRome();
  let costs: BankCosts | null = null;
  let error: string | null = null;
  if (hasStore()) {
    try {
      const sessions = await listSessions();
      if (sessions.length) {
        const { moves } = await loadMovements(psuHeadersFrom(await headers()));
        costs = bankCosts(moves, today, sessions.map((s) => s.aspsp.name));
      }
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
  }

  const saving = costs ? costs.suggestions.filter((x) => x.item !== "canone").reduce((t, x) => t + x.yearly, 0) : 0;

  return (
    <main className="container">
      <Nav current="/costo-conti" />
      <h1 className="page-title">Costo dei conti</h1>
      <p className="page-lead">
        Quanto ti costano le banche in un anno: canone, commissioni, bollo, prelievi. Con cosa spostare per pagare meno.
      </p>
      {error && <div className="notice error">{error}</div>}
      {!costs && !error && (
        <div className="card empty">
          <p>Collega una banca per vedere quanto ti costa.</p>
          <Link className="btn btn-primary" href="/connect">Collega una banca</Link>
        </div>
      )}
      {costs && (
        <>
          {costs.yearly > 0 ? (
            <section className="hero" aria-labelledby="cost-label">
              <span id="cost-label" className="hero-label">Ti costano, all’anno</span>
              <div className="hero-value"><CountUp value={costs.yearly} good="down" /></div>
              <div className="hero-chips">
                <span className="chip">{eur(costs.total)} dal {day(costs.from)}</span>
                {saving > 0 && <span className="chip chip-pos">{eur(saving)} l’anno risparmiabili</span>}
              </div>
            </section>
          ) : (
            <section className="card free-state">
              <span className="icon-bubble tone-s1" aria-hidden><Icon name="shield" size={20} /></span>
              <div>
                <div className="form-title">I tuoi conti non ti costano niente</div>
                <p className="chart-note" style={{ margin: 0 }}>
                  Nessun canone, commissione o bollo nei movimenti dal {day(costs.from)} al {day(costs.to)}. Se arriva un costo nuovo lo vedi qui.
                </p>
              </div>
            </section>
          )}

          {costs.suggestions.length > 0 && (
            <section className="card chart-card">
              <div className="chart-title">Cosa puoi spostare</div>
              <ul className="claude-list">
                {costs.suggestions.map((s) => (
                  <li key={`${s.from}-${s.item}`}>{s.text}</li>
                ))}
              </ul>
            </section>
          )}

          {costs.yearly > 0 && costs.banks.map((b) => (
            <section key={b.bank} className="card bank">
              <div className="bank-head">
                <div className="bank-name">{b.bank}</div>
                <div className="bank-sum">{b.yearly > 0 ? `${eur(b.yearly)} l’anno` : "gratis"}</div>
              </div>
              {b.lines.length === 0 && <p className="bank-meta">Nessun costo nei movimenti letti.</p>}
              {b.lines.map((l) => (
                <div key={l.item} className="account">
                  <div>
                    <div className="account-label">{l.label}</div>
                    <div className="account-iban">
                      {l.count} {l.count === 1 ? "addebito" : "addebiti"}, {eur(l.total)} nel periodo, l’ultimo il {day(l.last)}
                      {l.item === "canone" && b.refunds > 0 ? ` (già tolti ${eur(b.refunds)} di cashback)` : ""}
                    </div>
                  </div>
                  <div className="amount">{eur(l.yearly)}</div>
                </div>
              ))}
            </section>
          ))}
          {costs.yearly === 0 && costs.banks.length > 0 && (
            <section className="card chart-card">
              <div className="chart-title">Le banche controllate</div>
              <div className="tx-list">
                {costs.banks.map((b) => (
                  <div key={b.bank} className="rule">
                    <span className="swatch" style={{ background: "var(--positive)" }} aria-hidden />
                    <span className="rule-main"><span className="tx-party">{b.bank}</span></span>
                    <span className="tx-dim">gratis</span>
                  </div>
                ))}
              </div>
            </section>
          )}
          <p className="chart-note">
            I costi si riconoscono dalle descrizioni della banca (categoria <Link href="/movimenti?cat=banca">Costi bancari</Link>), con cashback e rimborsi del canone già
            tolti; la stima annua parte da {String(costs.months).replace(".", ",")} mesi di movimenti. Se una commissione finisce in un’altra categoria, correggila da{" "}
            <Link href="/categorie">Categorie e regole</Link>.
          </p>
        </>
      )}
    </main>
  );
}
