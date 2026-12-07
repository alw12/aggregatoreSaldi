import { describe, expect, it } from "vitest";
import type { Movement } from "@/lib/flows";
import { coachMessage as raw, type CoachInput } from "@/lib/budget-coach";

// Gli importi hanno lo spazio non separabile prima di "€": nei confronti basta uno spazio normale
const coachMessage = (i: CoachInput) => raw(i).replace(/\u00a0/g, " ");

let n = 0;
const mv = (date: string, amount: number, party: string, kind: Movement["kind"] = amount >= 0 ? "in" : "out"): Movement => ({
  id: `m${n++}`,
  date,
  amount,
  currency: "EUR",
  party,
  account: "Banca, Conto",
  kind,
});

/** Tre mesi interi uguali (stipendio, affitto, spesa, ristoranti, Netflix) e l'inizio di dicembre. */
function history(): Movement[] {
  const out: Movement[] = [];
  for (const m of ["2026-09", "2026-10", "2026-11"]) {
    out.push(mv(`${m}-01`, 2000, "Stipendio ACME"));
    out.push(mv(`${m}-02`, -700, "Affitto Rossi"));
    out.push(mv(`${m}-08`, -15.99, "Netflix.com"));
    for (const d of ["05", "12", "19", "26"]) out.push(mv(`${m}-${d}`, -100, "Esselunga"));
    for (const d of ["06", "20"]) out.push(mv(`${m}-${d}`, -120, "Ristorante Da Mario"));
  }
  out.push(mv("2026-12-01", 2000, "Stipendio ACME"));
  out.push(mv("2026-12-02", -700, "Affitto Rossi"));
  out.push(mv("2026-12-03", -100, "Esselunga"));
  out.push(mv("2026-12-04", -150, "Zalando"));
  return out;
}

const today = "2026-12-07";

describe("assistente del budget", () => {
  it("dice quanto si può spendere al giorno e cosa è ancora in arrivo", () => {
    const text = coachMessage({ moves: history(), limits: {}, goal: 300, today });
    expect(text).toContain("Il tuo budget");
    expect(text).toContain("al giorno");
    expect(text).toContain("Netflix.com 15,99 € l'8 dic");
    expect(text).toContain("Previsione di fine mese");
    expect(text).toContain("Negli ultimi 7 giorni hai speso");
  });

  it("segnala i tetti sforati, quelli da tenere d'occhio e quelli troppo bassi per come spendi", () => {
    const text = coachMessage({ moves: history(), limits: { shopping: 100, spesa: 150, ristoranti: 400 }, goal: 300, today });
    expect(text).toMatch(/Oltre il tetto: Shopping 150 € su 100 €/);
    // Spesa: 100 € su 150 € (67%) quando il mese è al 23%
    expect(text).toMatch(/Da tenere d'occhio: Spesa al 67%/);
    // Spesa: di solito 400 € al mese, tetto 150 €
    expect(text).toMatch(/Tetti sotto la tua spesa normale: Spesa 150 € \(di solito 400 €\)/);
    expect(text).not.toMatch(/Ristoranti e bar 400 €/);
  });

  it("quando l'obiettivo non torna dice quanto manca e dove tagliare", () => {
    const text = coachMessage({ moves: history(), limits: {}, goal: 1500, today });
    expect(text).toContain("non si raggiunge");
    expect(text).toMatch(/Per rientrare: Spesa ti costa di solito 400 €/);
  });

  it("senza obiettivo invita a impostarlo; senza mesi interi niente previsione", () => {
    expect(coachMessage({ moves: history(), limits: {}, goal: null, today })).toContain("Imposta un obiettivo");
    const fresh = coachMessage({ moves: [mv("2026-12-03", -20, "Bar")], limits: {}, goal: 300, today });
    expect(fresh).toContain("servono almeno un mese intero");
    expect(fresh).not.toContain("al giorno");
  });
});
