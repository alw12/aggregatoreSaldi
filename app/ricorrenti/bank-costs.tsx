import Link from "next/link";
import { CountUp } from "@/app/count-up";
import { Icon } from "@/app/icons";
import type { BankCosts } from "@/lib/bank-costs";

const eur = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" }).format(n);
const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("it-IT", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** In fondo a Ricorrenti. Quanto ti costano i conti: canoni, commissioni, bolli e prelievi, per banca e voce, con cosa spostare dove. */
export function BankCostsSection({ costs }: { costs: BankCosts }) {
  const saving = costs.suggestions.filter((x) => x.item !== "canone").reduce((t, x) => t + x.yearly, 0);

  return (
    <section aria-labelledby="costi">
      <h2 className="section-head" id="costi">Quanto costano i conti</h2>
      <p className="page-lead">In un anno: canone, commissioni, bollo, prelievi. Con cosa spostare per pagare meno.</p>
          {costs.yearly > 0 ? (
            <div className="tiles">
              <div className="tile">
                <span className="tile-label">Ti costano, all’anno</span>
                <span className="tile-value"><CountUp value={costs.yearly} good="down" /></span>
                <span className="tile-sub">{eur(costs.total)} dal {day(costs.from)}</span>
              </div>
              {saving > 0 && (
                <div className="tile">
                  <span className="tile-label">Risparmiabili, all’anno</span>
                  <span className="tile-value">{eur(saving)}</span>
                  <span className="tile-sub">spostando quello che altrove è gratis</span>
                </div>
              )}
            </div>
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
            <Link href="/categorie">Categorie</Link>.
          </p>
    </section>
  );
}
