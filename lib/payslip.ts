import type { TextItem } from "./pdf-text";

/**
 * Un cedolino letto dal PDF. Il formato è quello del Libro Unico del Lavoro più diffuso (griglia fissa
 * in fondo, voci retributive in righe con codice e descrizione): i riquadri si trovano per posizione,
 * le voci per descrizione. Importi in EUR, ore per ferie e permessi.
 */
export type Payslip = {
  month: string; // YYYY-MM, periodo di competenza
  payDate: string | null; // YYYY-MM-DD, data valuta dell'accredito
  employer: string | null;
  birthDate: string | null; // YYYY-MM-DD
  gross: number; // totale competenze
  deductions: number; // totale trattenute
  net: number;
  taxable: number | null; // imponibile fiscale del mese
  irpef: number | null; // imposta netta del mese
  inps: number; // contributi INPS a tuo carico
  surcharges: number; // addizionali regionale e comunale
  /** Fondo pensione: contributo trattenuto a te, contributi deducibili (tuoi + azienda), TFR versato. */
  pensionEmployee: number;
  pensionDeductible: number | null;
  pensionFund: string | null;
  tfrMonth: number | null; // TFR maturato nel mese
  tfrToFund: boolean; // il TFR del mese è andato al fondo pensione
  tfrPriorYears: number | null; // TFR maturato fino al 31/12 dell'anno prima
  tfrYear: number | null; // TFR maturato nell'anno
  tfrFundYear: number | null; // di cui versato al fondo pensione nell'anno
  taxableYear: number | null; // imponibile fiscale progressivo dell'anno
  mealVouchers: number | null; // buoni pasto del mese
  leaveHours: number | null; // ferie residue
  rolHours: number | null; // permessi (ROL) residui
  uploadedAt: string;
};

const MONTHS = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"];

/** "2.381,55" → 2381.55; "-4,45" → -4.45; null se non è un importo. */
export function itNumber(s: string): number | null {
  const t = s.trim();
  if (!/^-?\d{1,3}(\.\d{3})*(,\d+)?$|^-?\d+(,\d+)?$/.test(t)) return null;
  return Number(t.replace(/\./g, "").replace(",", "."));
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Contributo dell'azienda al fondo pensione: deducibili meno la tua parte (null se non si ricava). */
export function employerPension(p: Pick<Payslip, "pensionDeductible" | "pensionEmployee">): number | null {
  if (p.pensionDeductible === null) return null;
  const v = r2(p.pensionDeductible - p.pensionEmployee);
  return v >= 0 ? v : null;
}

/** Quanto è entrato nel fondo pensione nel mese: tuo + azienda + TFR (se va al fondo). */
export function pensionInflow(p: Payslip): number {
  return r2(p.pensionEmployee + (employerPension(p) ?? 0) + (p.tfrToFund ? (p.tfrMonth ?? 0) : 0));
}

type Row = { y: number; code: string; desc: string; cells: TextItem[] };

/** Le colonne delle voci, per x di partenza (gli importi sono allineati a destra: margini larghi). */
const col = (x: number) =>
  x < 230 ? null : x < 285 ? "qty" : x < 355 ? "base" : x < 435 ? "mid" : x < 512 ? "withheld" : "paid";

export function parsePayslip(items: TextItem[], now = new Date()): Payslip {
  const near = (y: number, tol = 3) => items.filter((i) => Math.abs(i.y - y) <= tol);
  /** Il primo importo nella fascia y±tol con x in [x0, x1). */
  const at = (y: number, x0: number, x1: number, tol = 3): number | null => {
    for (const i of near(y, tol)) if (i.x >= x0 && i.x < x1) {
      const n = itNumber(i.text);
      if (n !== null) return n;
    }
    return null;
  };

  // Periodo di competenza: "Novembre 2026"
  let month: string | null = null;
  for (const i of items) {
    const m = i.text.toLowerCase().match(/^(gennaio|febbraio|marzo|aprile|maggio|giugno|luglio|agosto|settembre|ottobre|novembre|dicembre)\s+(\d{4})$/);
    if (m && i.y > 500) {
      month = `${m[2]}-${String(MONTHS.indexOf(m[1]) + 1).padStart(2, "0")}`;
      break;
    }
  }
  if (!month) throw new Error("Non trovo il mese del cedolino: il formato non è quello atteso");

  const valuta = items.map((i) => i.text.match(/Data valuta:\s*(\d{2})-(\d{2})-(\d{4})/)).find(Boolean);
  const payDate = valuta ? `${valuta[3]}-${valuta[2]}-${valuta[1]}` : null;
  const birth = near(706, 4).map((i) => i.text.match(/^(\d{2})\/(\d{2})\/(\d{4})$/)).find((m) => m && Number(m[3]) < now.getUTCFullYear() - 14);
  const employer = items.filter((i) => i.y > 735 && i.x < 120 && /[A-Za-z]{3}/.test(i.text)).sort((a, b) => b.y - a.y)[0]?.text ?? null;

  // Riquadri in fondo (griglia fissa)
  const gross = at(218.5, 512, 600);
  const deductions = at(218.5, 435, 512);
  const net = at(167.5, 470, 600);
  if (gross === null || net === null) throw new Error("Non trovo netto e totale competenze: il formato non è quello atteso");

  // Voci: righe con codice a sinistra e descrizione
  const rows: Row[] = [];
  for (const i of items.filter((i) => i.y > 250 && i.y < 545).sort((a, b) => b.y - a.y || a.x - b.x)) {
    const row = rows.find((r) => Math.abs(r.y - i.y) <= 1.5);
    if (row) {
      if (i.x >= 55 && i.x < 190 && !row.desc) row.desc = i.text;
      else if (i.x < 50 && !row.code) row.code = i.text;
      else row.cells.push(i);
    } else {
      rows.push({ y: i.y, code: i.x < 50 ? i.text : "", desc: i.x >= 55 && i.x < 190 ? i.text : "", cells: i.x >= 190 ? [i] : [] });
    }
  }
  const value = (r: Row, c: ReturnType<typeof col>) => {
    for (const cell of r.cells) if (col(cell.x) === c) {
      const n = itNumber(cell.text);
      if (n !== null) return n;
    }
    return null;
  };
  const employeeShare = (r: Row) => r.cells.some((c) => /c\/DIP/i.test(c.text));
  const isFund = (d: string) => /pens|fondo|previd|f\.?\s*compl/i.test(d) && !/tesor|inps/i.test(d);

  let inps = 0, surcharges = 0, pensionEmployee = 0;
  let pensionDeductible: number | null = null, pensionFund: string | null = null;
  let tfrMonth: number | null = null, tfrToFund = false, mealVouchers: number | null = null;
  for (const r of rows) {
    const d = r.desc;
    if (!d) continue;
    const withheld = value(r, "withheld");
    if (/^INPS/i.test(d) && withheld !== null) inps += withheld;
    else if (/addizional/i.test(d) && withheld !== null) surcharges += withheld;
    else if (isFund(d) && employeeShare(r) && withheld !== null) pensionEmployee += withheld;
    else if (isFund(d) && !/tfr/i.test(d) && !employeeShare(r) && value(r, "base") !== null) {
      pensionDeductible = (pensionDeductible ?? 0) + (value(r, "base") ?? 0);
      pensionFund = d;
    } else if (/tfr/i.test(d) && value(r, "mid") !== null) {
      tfrMonth = (tfrMonth ?? 0) + (value(r, "mid") ?? 0);
      tfrToFund = isFund(d.replace(/tfr/i, ""));
    } else if (/buon[oi] pasto/i.test(d) && value(r, "mid") !== null) {
      mealVouchers = value(r, "mid");
    }
  }

  // Residui di ferie e permessi: colonna "Saldo"
  const balance = (label: RegExp) => {
    const row = items.find((i) => label.test(i.text) && i.x < 60 && i.y < 100);
    return row ? at(row.y, 430, 490, 1.5) : null;
  };

  return {
    month,
    payDate,
    employer,
    birthDate: birth ? `${birth[3]}-${birth[2]}-${birth[1]}` : null,
    gross,
    deductions: deductions ?? r2(gross - net),
    net,
    taxable: at(243, 260, 350),
    irpef: at(144.5, 512, 600),
    inps: r2(inps),
    surcharges: r2(surcharges),
    pensionEmployee: r2(pensionEmployee),
    pensionDeductible: pensionDeductible === null ? null : r2(pensionDeductible),
    pensionFund,
    tfrMonth: tfrMonth === null ? null : r2(tfrMonth),
    tfrToFund,
    tfrPriorYears: at(169.9, 20, 110),
    tfrYear: at(169.9, 180, 250),
    tfrFundYear: at(169.5, 250, 330),
    taxableYear: at(121.3, 210, 290),
    mealVouchers,
    leaveHours: balance(/^FERIE$/i),
    rolHours: balance(/^R\.?O\.?L\.?$/i),
    uploadedAt: now.toISOString(),
  };
}
