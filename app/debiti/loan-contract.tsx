"use client";

import { useMemo, useState } from "react";
import {
  amortization,
  compareAlternatives,
  compareSentence,
  loanCosts,
  loanStatus,
  simulatePrepayment,
  type Alternative,
  type LoanContract,
} from "@/lib/loan";

const eur = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" }).format(n);
const pct = (n: number | null | undefined) => (n == null ? "—" : `${n.toFixed(2).replace(".", ",")}%`);
const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("it-IT", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const num = (s: string) => {
  const n = Number(s.replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n : 0;
};

/**
 * Prestito con i numeri del contratto: costo vero (TAN, TAEG con e senza spese, costo reale senza la polizza),
 * dove sei oggi nel piano, simulatore di estinzione anticipata con il confronto "estinguere o investire" e il
 * piano rata per rata.
 */
export function LoanContractView({ id, name, loan, today, alternatives }: { id: string; name: string; loan: LoanContract; today: string; alternatives: Alternative[] }) {
  const costs = useMemo(() => loanCosts(loan), [loan]);
  const plan = useMemo(() => amortization(loan), [loan]);
  const st = useMemo(() => loanStatus(loan, today, plan), [loan, today, plan]);
  const [extra, setExtra] = useState("");
  const [date, setDate] = useState(today);
  const [showPlan, setShowPlan] = useState(false);
  const x = num(extra);
  const sims = useMemo(
    () => (x > 0 && date ? { rata: simulatePrepayment(loan, x, date, "rata"), durata: simulatePrepayment(loan, x, date, "durata") } : null),
    [loan, x, date],
  );
  if (!costs) return null;
  const debtRate = costs.taeg;
  const cmp = compareAlternatives(debtRate, alternatives);

  return (
    <section className="card chart-card">
      <div className="chart-title">Contratto: {name}</div>
      <div className="tiles">
        <div className="tile">
          <span className="tile-label">TAN</span>
          <span className="tile-value loan-figure">{pct(costs.tan)}</span>
          <span className="tile-sub">ricavato da capitale, durata e rata</span>
        </div>
        <div className="tile">
          <span className="tile-label">TAEG con le spese</span>
          <span className="tile-value loan-figure">{pct(costs.taeg)}</span>
          <span className="tile-sub">sulla rata sola {pct(costs.taegBase)}</span>
        </div>
        {costs.realCost !== null && (
          <div className="tile">
            <span className="tile-label">Costo reale</span>
            <span className="tile-value loan-figure">{pct(costs.realCost)}</span>
            <span className="tile-sub">sui soldi ricevuti davvero, senza la polizza</span>
          </div>
        )}
      </div>
      {costs.declaredTaeg !== null && (
        <p className={costs.mismatch ? "notice error" : "chart-note"}>
          TAEG dichiarato {pct(costs.declaredTaeg)}, calcolato {pct(costs.taeg)}
          {costs.mismatch ? `: ${Math.abs(costs.gap!).toFixed(2).replace(".", ",")} punti di differenza, controlla i numeri inseriti o il contratto.` : ": tornano."}
        </p>
      )}

      <div className="tiles">
        <div className="tile">
          <span className="tile-label">Capitale residuo</span>
          <span className="tile-value loan-figure">{eur(st.capitalLeft)}</span>
          <span className="tile-sub">quello da restituire estinguendo oggi</span>
        </div>
        <div className="tile">
          <span className="tile-label">Rate</span>
          <span className="tile-value loan-figure">
            {st.paid} pagate, {st.left} restano
          </span>
          <span className="tile-sub">{st.lastDue ? `ultima il ${day(st.lastDue)}` : ""}</span>
        </div>
        <div className="tile">
          <span className="tile-label">Ancora da pagare</span>
          <span className="tile-value loan-figure">{eur(st.installmentsLeft)}</span>
          <span className="tile-sub">di cui {eur(st.interestLeft)} di interessi e {eur(st.feesLeft)} di spese</span>
        </div>
      </div>

      <div className="form-title" style={{ marginTop: 8 }}>Estinzione anticipata</div>
      <div className="form-grid" style={{ marginTop: 4 }}>
        <label>
          Quanto restituisci (€)
          <input inputMode="decimal" value={extra} onChange={(e) => setExtra(e.target.value)} placeholder={`es. 2.000 (tutto: ${eur(st.capitalLeft)})`} />
        </label>
        <label>
          Quando
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
      </div>
      {sims && (sims.rata || sims.durata) && (
        <table className="scenarios" style={{ marginTop: 10 }}>
          <thead>
            <tr>
              <th />
              <th>Riduci la rata</th>
              <th>Riduci la durata</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Dopo</td>
              <td>{sims.rata?.full ? "estinto" : sims.rata?.newInstallment != null ? `rata ${eur(sims.rata.newInstallment)}` : "—"}</td>
              <td>{sims.durata?.full ? "estinto" : sims.durata?.newEnd ? `fine ${day(sims.durata.newEnd)}` : "—"}</td>
            </tr>
            <tr>
              <td>Rate in meno</td>
              <td>{sims.rata?.installmentsSaved ?? "—"}</td>
              <td>{sims.durata?.installmentsSaved ?? "—"}</td>
            </tr>
            <tr>
              <td>Interessi risparmiati</td>
              <td>{sims.rata ? eur(sims.rata.interestSaved) : "—"}</td>
              <td>{sims.durata ? eur(sims.durata.interestSaved) : "—"}</td>
            </tr>
            <tr>
              <td>Spese d’incasso risparmiate</td>
              <td>{sims.rata ? eur(sims.rata.feesSaved) : "—"}</td>
              <td>{sims.durata ? eur(sims.durata.feesSaved) : "—"}</td>
            </tr>
            <tr>
              <td>Penale massima</td>
              <td>{sims.rata ? eur(sims.rata.penalty) : "—"}</td>
              <td>{sims.durata ? eur(sims.durata.penalty) : "—"}</td>
            </tr>
            <tr>
              <td>Rimborso polizza</td>
              <td>{sims.rata ? eur(sims.rata.insuranceRefund) : "—"}</td>
              <td>{sims.durata ? eur(sims.durata.insuranceRefund) : "—"}</td>
            </tr>
            <tr>
              <td>
                <strong>Guadagno netto</strong>
              </td>
              <td>
                <strong>{sims.rata ? eur(sims.rata.netSaving) : "—"}</strong>
              </td>
              <td>
                <strong>{sims.durata ? eur(sims.durata.netSaving) : "—"}</strong>
              </td>
            </tr>
            <tr>
              <td>Rendimento annuo</td>
              <td>{pct(sims.rata?.annualReturn)}</td>
              <td>{pct(sims.durata?.annualReturn)}</td>
            </tr>
          </tbody>
        </table>
      )}
      <p className="chart-note" style={{ marginTop: 10 }}>
        Penale (art. 125-sexies TUB): nessuna fino a 10.000 € rimborsati in 12 mesi, poi 1% (0,5% nell’ultimo anno), mai oltre gli interessi che restano.
        La polizza si rimborsa pro rata dei mesi non goduti{loan.insuranceRefundCost ? `, meno ${eur(loan.insuranceRefundCost)} di spese` : ""}.
      </p>

      <div className="form-title" style={{ marginTop: 8 }}>Estinguere o investire</div>
      <div className="hbars" style={{ marginTop: 6 }}>
        {[{ label: "Estinzione (garantito)", net: debtRate, risky: false, better: false }, ...cmp].map((c) => (
          <div key={c.label} className="hbar">
            <div className="hbar-label">{c.label}</div>
            <div className="hbar-track">
              <div className="hbar-fill" style={{ width: `${Math.max(2, Math.min(100, (c.net / Math.max(debtRate, ...cmp.map((y) => y.net))) * 100))}%` }} />
            </div>
            <div className="hbar-value">{pct(c.net)}</div>
          </div>
        ))}
      </div>
      <p className="chart-note" style={{ marginTop: 8 }}>
        {compareSentence(debtRate, cmp)} Rendimenti delle alternative al netto delle tasse; si cambiano qui sotto in “Rendimenti attesi”.
      </p>

      {(loan.prepayments?.length ?? 0) > 0 && (
        <>
          <div className="form-title" style={{ marginTop: 8 }}>Estinzioni parziali fatte</div>
          {loan.prepayments!.map((p, i) => (
            <div key={`${p.date}-${i}`} className="account">
              <div>
                <div className="account-label">{eur(p.amount)}</div>
                <div className="account-iban">
                  il {day(p.date)}, {p.mode === "rata" ? "rata ridotta" : "durata ridotta"}
                </div>
              </div>
              <form method="post" action="/api/debts">
                <input type="hidden" name="action" value="unprepay" />
                <input type="hidden" name="id" value={id} />
                <input type="hidden" name="index" value={i} />
                <button className="btn btn-ghost danger" type="submit">Togli</button>
              </form>
            </div>
          ))}
        </>
      )}
      <details className="group" style={{ marginTop: 10 }}>
        <summary>Registra un’estinzione parziale già fatta</summary>
        <form className="form-grid" method="post" action="/api/debts" style={{ marginTop: 8 }}>
          <input type="hidden" name="action" value="prepay" />
          <input type="hidden" name="id" value={id} />
          <label>
            Importo in €
            <input name="amount" required inputMode="decimal" />
          </label>
          <label>
            Data
            <input name="date" type="date" required defaultValue={today} />
          </label>
          <label>
            Cosa hai scelto
            <select name="mode" defaultValue="rata">
              <option value="rata">Riduci la rata</option>
              <option value="durata">Riduci la durata</option>
            </select>
          </label>
          <button className="btn btn-primary" type="submit">Aggiungi</button>
        </form>
      </details>

      <button type="button" className="btn btn-ghost" style={{ marginTop: 10 }} onClick={() => setShowPlan((v) => !v)}>
        {showPlan ? "Nascondi il piano" : `Piano rata per rata (${plan.length})`}
      </button>
      {showPlan && (
        <div style={{ overflowX: "auto" }}>
          <table className="scenarios" style={{ marginTop: 8 }}>
            <thead>
              <tr>
                <th>#</th>
                <th>Data</th>
                <th>Capitale</th>
                <th>Interessi</th>
                <th>Addebito</th>
                <th>Residuo</th>
              </tr>
            </thead>
            <tbody>
              {plan.map((p) => (
                <tr key={p.n} style={p.date <= today ? { opacity: 0.55 } : undefined}>
                  <td>{p.n}</td>
                  <td>{day(p.date)}</td>
                  <td>{eur(p.principal)}</td>
                  <td>{eur(p.interest)}</td>
                  <td>{eur(p.total)}</td>
                  <td>
                    {eur(p.balance)}
                    {p.prepaid ? ` (−${eur(p.prepaid)})` : ""}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
