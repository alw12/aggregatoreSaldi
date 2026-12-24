import type { TextItem } from "./pdf-text";

/**
 * Un cedolino letto dal PDF. Il formato è quello del Libro Unico del Lavoro più diffuso (griglia fissa
 * in fondo, voci retributive in righe con codice e descrizione): i riquadri si trovano per posizione,
 * le voci per descrizione. Importi in EUR, ore per ferie e permessi.
 */
export type Payslip = {
  month: string; // YYYY-MM, periodo di competenza
  /** Mensilità aggiuntiva: un cedolino a parte, nello stesso mese di quello normale (assente = cedolino del mese). */
  extra?: Extra | null;
  payDate: string | null; // YYYY-MM-DD, data valuta dell'accredito
  employer: string | null;
  /** Dove: sede dell'azienda, data di assunzione, banca e IBAN su cui arriva il netto (assenti nei cedolini letti prima). */
  employerCity?: string | null;
  hiredAt?: string | null; // YYYY-MM-DD
  bank?: string | null;
  iban?: string | null;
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
  mealVouchers: number | null; // buoni pasto del mese, in euro
  /** Quanti buoni e quanto vale ciascuno, se il cedolino lo dice (assenti nei cedolini caricati prima). */
  mealVoucherCount?: number | null;
  mealVoucherValue?: number | null;
  leaveHours: number | null; // ferie residue
  rolHours: number | null; // permessi (ROL) residui
  uploadedAt: string;
};

export type Extra = "tredicesima" | "quattordicesima";

/**
 * Chiave del cedolino: il mese ("2026-12") per quello normale, con "-13" o "-14" per tredicesima e
 * quattordicesima, che hanno lo stesso periodo di competenza ma sono un cedolino a parte.
 */
export const payslipId = (p: Pick<Payslip, "month" | "extra">) => (p.extra ? `${p.month}-${p.extra === "tredicesima" ? 13 : 14}` : p.month);
export const PAYSLIP_ID_RE = /^\d{4}-(0[1-9]|1[0-2])(-1[34])?$/;
/** "2026-12-13" → "Tredicesima 2026"; "2026-12" → null (è un mese normale). */
export const extraOfId = (id: string): Extra | null => (id.endsWith("-13") && id.length === 10 ? "tredicesima" : id.endsWith("-14") && id.length === 10 ? "quattordicesima" : null);

/** I cedolini del mese, senza tredicesima e quattordicesima: per "l'ultimo stipendio", medie e versamenti mensili. */
export const regularSlips = <P extends Pick<Payslip, "extra">>(slips: P[]) => slips.filter((p) => !p.extra);

/** In ordine di tempo: per mese, e nello stesso mese per data dell'accredito (la tredicesima di solito arriva prima). */
export function sortSlips<P extends Pick<Payslip, "month" | "extra" | "payDate">>(slips: P[]): P[] {
  const when = (p: P) => p.payDate ?? `${p.month}-${p.extra ? "15" : "27"}`;
  return [...slips].sort((a, b) => a.month.localeCompare(b.month) || when(a).localeCompare(when(b)));
}

/** Tredicesima o quattordicesima, da una scritta del cedolino ("Tredicesima", "13ma mensilità", "XIV mensilità"…). */
function extraOf(text: string): Extra | null {
  const t = text.toLowerCase();
  if (/^(tredicesima|13\s*(ma|a|°|ª)?\s*mensilit[aà]|xiii\s*mensilit[aà]|mensilit[aà]\s*aggiuntiva)$/.test(t.trim())) return "tredicesima";
  if (/^(quattordicesima|14\s*(ma|a|°|ª)?\s*mensilit[aà]|xiv\s*mensilit[aà])$/.test(t.trim())) return "quattordicesima";
  return null;
}

const MONTHS = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"];

/** "2.381,55" → 2381.55; "-4,45" → -4.45; null se non è un importo. */
export function itNumber(s: string): number | null {
  const t = s.trim();
  if (!/^-?\d{1,3}(\.\d{3})*(,\d+)?$|^-?\d+(,\d+)?$/.test(t)) return null;
  return Number(t.replace(/\./g, "").replace(",", "."));
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Il netto del mese da confrontare con la pensione: la media degli ultimi tre cedolini normali. */
export function usualNet(slips: Payslip[]): number | null {
  const last = regularSlips(slips).slice(-3);
  return last.length ? r2(last.reduce((s, p) => s + p.net, 0) / last.length) : null;
}

/**
 * Lordo letto male: con un anticipo e il suo recupero la stessa retribuzione può finire due volte nelle competenze.
 * Il lordo vero è circa l'imponibile più quello che è stato tolto prima (INPS e fondo pensione).
 */
export function grossLooksDoubled(p: Pick<Payslip, "gross" | "taxable" | "inps" | "pensionEmployee">): boolean {
  if (!p.taxable) return false;
  return p.gross > (p.taxable + p.inps + p.pensionEmployee) * 1.6;
}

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

const IBAN_RE = /^IT\d{2}[A-Z]\d{10}[0-9A-Z]{12}$/;
const MONTH_RE = /^(gennaio|febbraio|marzo|aprile|maggio|giugno|luglio|agosto|settembre|ottobre|novembre|dicembre)\s+(\d{4})$/;
const ymOf = (m: RegExpMatchArray) => `${m[2]}-${String(MONTHS.indexOf(m[1]) + 1).padStart(2, "0")}`;
const isoOf = (d: string) => d.replace(/^(\d{2})[-/](\d{2})[-/](\d{4})$/, "$3-$2-$1");

/** Legge un cedolino: formato Zucchetti o Libro Unico del Lavoro a griglia fissa. */
export function parsePayslip(items: TextItem[], now = new Date()): Payslip {
  return items.some((i) => /ZUCCHETTI/i.test(i.text)) ? parseZucchetti(items, now) : parseLul(items, now);
}

/**
 * Cedolino Zucchetti (modello "per procedure della ZUCCHETTI di Lodi"): voci con codice e descrizione,
 * colonne importo base, trattenute e competenze; totali, ferie, progressivi e banca in fondo all'ultima
 * pagina. Le pagine senza il periodo (es. il cartellino presenze) si saltano.
 */
function parseZucchetti(all: TextItem[], now: Date): Payslip {
  // "Ottobre 2024", anche con le righe delle voci su più pagine: "Ottobre 2024  1/28", "Ottobre 2024  29/31"
  const period = (i: TextItem) => (i.y > 700 && i.x > 380 ? i.text.toLowerCase().replace(/\s+\d+\/\d+$/, "").trim().match(MONTH_RE) : null);
  const head = all.find(period);
  if (!head) throw new Error("Non trovo il mese del cedolino: il formato non è quello atteso");
  const month = ymOf(period(head)!);
  const pages = new Set(all.filter((i) => period(i)?.[0] === period(head)![0]).map((i) => i.page));
  const items = all.filter((i) => pages.has(i.page));
  // Tredicesima o quattordicesima: scritta nell'intestazione, accanto al periodo (le voci stanno più in basso)
  const extra = items.filter((i) => i.y > 700).map((i) => extraOf(i.text)).find(Boolean) ?? null;
  const near = (y: number, x0: number, x1: number, tol = 2.5) => items.filter((i) => Math.abs(i.y - y) <= tol && i.x >= x0 && i.x < x1);
  const num = (y: number, x0: number, x1: number, tol = 2.5) => near(y, x0, x1, tol).map((i) => itNumber(i.text)).find((n) => n !== null) ?? null;
  /** Il valore sotto un'etichetta (riquadri dei progressivi e delle ferie). */
  const under = (label: RegExp, dy: number, dx = 20) => {
    const l = items.find((i) => label.test(i.text));
    return l ? num(l.y - dy, l.x - dx, l.x + dx + 30, 3) : null;
  };

  // Voci: una riga per y, codice a x≈40, descrizione a x≈69, poi le colonne
  type ZRow = { y: number; page?: number; desc: string; cells: TextItem[] };
  const rows: ZRow[] = [];
  for (const i of items.filter((i) => i.y > 255 && i.y < 560).sort((a, b) => b.y - a.y || a.x - b.x)) {
    const row = rows.find((r) => r.page === i.page && Math.abs(r.y - i.y) <= 1.5);
    if (i.x >= 60 && i.x < 120 && !(row?.desc)) {
      if (row) row.desc = i.text.replace(/\s{2,}MP$/, "").trim();
      else rows.push({ y: i.y, page: i.page, desc: i.text.replace(/\s{2,}MP$/, "").trim(), cells: [] });
    } else if (i.x >= 180) {
      if (row) row.cells.push(i);
      else rows.push({ y: i.y, page: i.page, desc: "", cells: [i] });
    }
  }
  const cell = (r: ZRow, x0: number, x1: number) => r.cells.map((c) => (c.x >= x0 && c.x < x1 ? itNumber(c.text) : null)).find((n) => n !== null) ?? null;
  const base = (r: ZRow) => cell(r, 270, 335);
  const withheld = (r: ZRow) => cell(r, 440, 505);
  const isFund = (d: string) => /pens|fondo|previd|f\.?\s*compl/i.test(d) && !/tesor|inps/i.test(d);

  let inps = 0, surcharges = 0, pensionEmployee = 0;
  let irpef: number | null = null, taxable: number | null = null, tfrMonth: number | null = null, tfrToFund = false;
  const meal = mealAcc();
  // Retribuzione pagata in anticipo e poi recuperata: entra nelle competenze e nelle trattenute, ma si annulla
  let recovered = 0;
  // Le retribuzioni pagate in anticipo, da abbinare al recupero dello stesso importo comunque sia scritto
  const advances = rows.filter((r) => /anticip|acconto/i.test(r.desc) && !/recuper/i.test(r.desc)).map((r) => cell(r, 505, 600)).filter((v): v is number => v !== null);
  const isRecovery = (d: string, w: number) => {
    if (/^recupero anticip/i.test(d)) return true;
    if (!/recup|anticip|acconto|gi[aà] (erogat|corrispost|pagat)/i.test(d)) return false;
    const k = advances.findIndex((a) => Math.abs(a - w) < 0.015);
    if (k < 0) return false;
    advances.splice(k, 1);
    return true;
  };
  for (const r of rows) {
    const d = r.desc;
    const w = withheld(r);
    if (!d) continue;
    if (w !== null && isRecovery(d, w)) recovered += w;
    else if (/^contribut/i.test(d) && w !== null) inps += w;
    // Esonero contributivo: torna in busta tra le competenze, quindi riduce i contributi a tuo carico
    else if (/^esonero/i.test(d) && cell(r, 505, 600) !== null) inps -= cell(r, 505, 600) ?? 0;
    else if (/addiz/i.test(d) && w !== null) surcharges += w;
    else if (/^ritenut[ae] irpef/i.test(d) && w !== null) irpef = (irpef ?? 0) + w;
    else if (/^imponibile irpef/i.test(d) && base(r) !== null) taxable = base(r);
    else if (/t\.?f\.?r/i.test(d) && /quota|maturat/i.test(d) && base(r) !== null) {
      tfrMonth = (tfrMonth ?? 0) + (base(r) ?? 0);
      tfrToFund ||= isFund(d.replace(/t\.?f\.?r/i, ""));
    } else if (isFund(d) && w !== null) pensionEmployee += w;
    else if (/buon[oi] pasto/i.test(d)) {
      // Importo unitario nella colonna base, quantità in quella di riferimento, totale tra le competenze
      const paid = cell(r, 505, 600);
      if (paid !== null) meal.add(paid, cell(r, 335, 440), cell(r, 270, 335));
      else if (w === null) meal.add(base(r) ?? 0, null, null);
    }
  }

  // Totali in fondo: competenze sopra, trattenute sotto, netto nel riquadro
  const totalPaid = num(136, 520, 600, 3);
  const totalWithheld = num(124, 520, 600, 3);
  const net = num(94, 470, 556, 3);
  if (totalPaid === null || net === null) throw new Error("Non trovo netto e totale competenze: il formato non è quello atteso");
  const gross = r2(totalPaid - recovered);
  const deductions = totalWithheld === null ? null : r2(totalWithheld - recovered);

  const dates = near(669, 20, 140, 4).filter((i) => /^\d{2}-\d{2}-\d{4}$/.test(i.text)).sort((a, b) => a.x - b.x);
  const birth = dates.find((d) => Number(d.text.slice(6)) < now.getUTCFullYear() - 14);
  const hired = dates.find((d) => d.text !== birth?.text && Number(d.text.slice(6)) >= Number(birth?.text.slice(6) ?? 0) + 14);
  const employer = items.filter((i) => i.y > 795 && i.x > 60 && i.x < 400 && /[A-Za-z]{3}/.test(i.text)).sort((a, b) => b.y - a.y)[0]?.text ?? null;
  const city = near(772, 60, 230, 3).find((i) => /^[A-Za-zÀ-ÿ' ]{3,}$/.test(i.text))?.text ?? null;
  const iban = items.find((i) => IBAN_RE.test(i.text.replace(/\s/g, "")));
  const bank = iban ? items.filter((i) => i.x > 400 && i.y > iban.y + 15 && i.y < iban.y + 35 && /[A-Za-z]{3}/.test(i.text)).sort((a, b) => b.y - a.y)[0]?.text ?? null : null;
  const balance = (label: RegExp) => {
    const row = items.find((i) => label.test(i.text) && i.x < 60 && i.y < 140);
    const col = items.find((i) => /^saldo$/i.test(i.text) && i.y < 145);
    return row && col ? num(row.y, col.x - 15, col.x + 40, 2) : null;
  };
  const leave = balance(/^ferie$/i);
  const rol = balance(/^(permessi|r\.?o\.?l\.?)$/i);

  return {
    month,
    extra,
    payDate: null,
    employer,
    employerCity: city,
    hiredAt: hired ? isoOf(hired.text) : null,
    bank,
    iban: iban ? iban.text.replace(/\s/g, "") : null,
    birthDate: birth ? isoOf(birth.text) : null,
    gross,
    deductions: deductions ?? r2(gross - net),
    net,
    taxable,
    irpef: irpef === null ? null : r2(irpef),
    inps: r2(inps),
    surcharges: r2(surcharges),
    pensionEmployee: r2(pensionEmployee),
    pensionDeductible: null,
    pensionFund: null,
    tfrMonth: tfrMonth === null ? null : r2(tfrMonth),
    tfrToFund,
    tfrPriorYears: null,
    tfrYear: null,
    tfrFundYear: null,
    taxableYear: under(/^imp\.?\s*irpef$/i, 13),
    ...meal.result(),
    leaveHours: leave === null ? null : r2(leave),
    rolHours: rol === null ? null : r2(rol),
    uploadedAt: now.toISOString(),
  };
}

/**
 * Buoni pasto: somma delle righe (es. parte esente e parte tassata). Il numero viene dalla quantità
 * scritta, oppure dal totale diviso il valore del singolo buono quando torna un numero intero;
 * se una riga non lo dice, resta solo il totale.
 */
function mealAcc() {
  let total: number | null = null;
  const counts: (number | null)[] = [];
  return {
    add(amount: number, qty: number | null, unit: number | null) {
      if (amount <= 0) return;
      total = r2((total ?? 0) + amount);
      // Un buono vale da 1 a 20 euro: oltre, nella colonna c'è altro
      const u = unit !== null && unit >= 1 && unit <= 20 ? unit : null;
      let n = qty !== null && Number.isInteger(qty) && qty > 0 && qty <= 31 ? qty : null;
      if (n === null && u !== null) {
        const q = amount / u;
        if (Math.abs(q - Math.round(q)) < 0.01 && Math.round(q) <= 31) n = Math.round(q);
      }
      counts.push(n);
    },
    result(): Pick<Payslip, "mealVouchers" | "mealVoucherCount" | "mealVoucherValue"> {
      if (total === null || !counts.length || counts.some((n) => n === null)) return { mealVouchers: total, mealVoucherCount: null, mealVoucherValue: null };
      const ns = counts as number[];
      // Stesso numero su ogni riga (parte esente e parte tassata dello stesso buono): sono gli stessi buoni
      if (ns.every((n) => n === ns[0])) return { mealVouchers: total, mealVoucherCount: ns[0], mealVoucherValue: r2(total / ns[0]) };
      // Buoni diversi (es. elettronici e cartacei): si contano tutti, il valore non è uno solo
      return { mealVouchers: total, mealVoucherCount: ns.reduce((a, b) => a + b, 0), mealVoucherValue: null };
    },
  };
}

function parseLul(items: TextItem[], now: Date): Payslip {
  const near = (y: number, tol = 3) => items.filter((i) => Math.abs(i.y - y) <= tol);
  /** Il primo importo nella fascia y±tol con x in [x0, x1). */
  const at = (y: number, x0: number, x1: number, tol = 3): number | null => {
    for (const i of near(y, tol)) if (i.x >= x0 && i.x < x1) {
      const n = itNumber(i.text);
      if (n !== null) return n;
    }
    return null;
  };

  // Periodo di competenza: "Novembre 2026", con accanto "Tredicesima" se è la mensilità aggiuntiva
  let month: string | null = null;
  let extra: Extra | null = null;
  for (const i of items) {
    const m = i.text.toLowerCase().match(/^(gennaio|febbraio|marzo|aprile|maggio|giugno|luglio|agosto|settembre|ottobre|novembre|dicembre)\s+(\d{4})$/);
    if (m && i.y > 500) {
      month = `${m[2]}-${String(MONTHS.indexOf(m[1]) + 1).padStart(2, "0")}`;
      extra = items.filter((x) => Math.abs(x.y - i.y) <= 3 && x.x > i.x).map((x) => extraOf(x.text)).find(Boolean) ?? null;
      break;
    }
  }
  if (!month) throw new Error("Non trovo il mese del cedolino: il formato non è quello atteso");

  const valuta = items.map((i) => i.text.match(/Data valuta:\s*(\d{2})-(\d{2})-(\d{4})/)).find(Boolean);
  const payDate = valuta ? `${valuta[3]}-${valuta[2]}-${valuta[1]}` : null;
  const birth = near(706, 4).map((i) => i.text.match(/^(\d{2})\/(\d{2})\/(\d{4})$/)).find((m) => m && Number(m[3]) < now.getUTCFullYear() - 14);
  // L'azienda è la prima scritta in alto a sinistra, sotto il titolo del Libro Unico se c'è
  const employer = items.filter((i) => i.y > 735 && i.x < 120 && /[A-Za-z]{3}/.test(i.text) && !/libro unico/i.test(i.text)).sort((a, b) => b.y - a.y)[0]?.text ?? null;
  // Sede: la città dopo il CAP ("20154  MILANO"); assunzione: la data sotto "Data Assunzione"
  const cap = items.find((i) => i.y > 700 && i.x < 60 && /^\d{5}$/.test(i.text));
  const city = cap ? (items.find((i) => Math.abs(i.y - cap.y) <= 1.5 && i.x > cap.x && i.x < 200 && /^[A-Za-zÀ-ÿ' ]{3,}$/.test(i.text))?.text.trim() ?? null) : null;
  const hiredLabel = items.find((i) => /^data assunzione$/i.test(i.text.trim()));
  const hired = hiredLabel
    ? items.map((i) => (i.y < hiredLabel.y && i.y > hiredLabel.y - 12 && Math.abs(i.x - hiredLabel.x) <= 12 ? i.text.match(/^(\d{2})\/(\d{2})\/(\d{4})$/) : null)).find(Boolean)
    : null;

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
  let tfrMonth: number | null = null, tfrToFund = false;
  const meal = mealAcc();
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
      meal.add(value(r, "mid") ?? 0, value(r, "qty"), value(r, "base"));
    }
  }

  // Residui di ferie e permessi: colonna "Saldo"
  const balance = (label: RegExp) => {
    const row = items.find((i) => label.test(i.text) && i.x < 60 && i.y < 100);
    return row ? at(row.y, 430, 490, 1.5) : null;
  };

  const iban = items.find((i) => IBAN_RE.test(i.text.replace(/\s/g, "")));

  return {
    month,
    extra,
    payDate,
    employer,
    employerCity: city,
    hiredAt: hired ? `${hired[3]}-${hired[2]}-${hired[1]}` : null,
    bank: null,
    iban: iban ? iban.text.replace(/\s/g, "") : null,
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
    ...meal.result(),
    leaveHours: balance(/^FERIE$/i),
    rolHours: balance(/^R\.?O\.?L\.?$/i),
    uploadedAt: now.toISOString(),
  };
}

const shiftDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const gap = (a: string, b: string) => Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000;

type Credit = { date: string; amount: number; currency: string; account: string };

/**
 * Il movimento in banca del netto: un'entrata dello stesso importo vicino alla data valuta oppure, se non
 * c'è, dal 1° del mese del cedolino a 45 giorni dopo la sua fine. Il più vicino alla data attesa.
 */
export function findCredit<M extends Credit>(p: Pick<Payslip, "month" | "net" | "payDate">, moves: M[]): M | null {
  const [y, m] = p.month.split("-").map(Number);
  const monthEnd = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  const from = p.payDate ? shiftDays(p.payDate, -5) : `${p.month}-01`;
  const to = p.payDate ? shiftDays(p.payDate, 5) : shiftDays(monthEnd, 45);
  const target = p.payDate ?? `${p.month}-27`;
  return (
    moves
      .filter((x) => x.currency === "EUR" && x.amount > 0 && Math.abs(x.amount - p.net) < 0.015 && x.date >= from && x.date <= to)
      .sort((a, b) => gap(a.date, target) - gap(b.date, target))[0] ?? null
  );
}

/** "ALFA COSTRUZIONI SPA" → "Alfa Costruzioni SpA": i nomi scritti tutti in maiuscolo, più leggibili. */
export function prettyName(s: string): string {
  if (s !== s.toUpperCase()) return s;
  return s
    .split(/(\s+)/)
    .map((w) => (/^(S\.?P\.?A\.?)$/.test(w) ? "SpA" : /^(S\.?R\.?L\.?|S\.?N\.?C\.?|S\.?A\.?S\.?|&|-)$/.test(w) ? w.replace(/\./g, "").replace("SRL", "Srl").replace("SNC", "Snc").replace("SAS", "Sas") : w.charAt(0) + w.slice(1).toLowerCase()))
    .join("");
}

export type EmployerGroup = {
  employer: string | null;
  city: string | null;
  hiredAt: string | null;
  first: string; // YYYY-MM del primo cedolino
  last: string;
  slips: Payslip[]; // dal più recente
  net: number;
};

/** I cedolini per azienda, dalla più recente: dove e quando hai lavorato. */
export function byEmployer(slips: Payslip[]): EmployerGroup[] {
  const key = (p: Payslip) => (p.employer ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const groups = new Map<string, Payslip[]>();
  for (const p of slips) groups.set(key(p), [...(groups.get(key(p)) ?? []), p]);
  return [...groups.values()]
    .map((list) => {
      const sorted = list.slice().sort((a, b) => b.month.localeCompare(a.month));
      return {
        employer: sorted[0].employer,
        city: sorted.find((p) => p.employerCity)?.employerCity ?? null,
        hiredAt: sorted.find((p) => p.hiredAt)?.hiredAt ?? null,
        first: sorted.at(-1)!.month,
        last: sorted[0].month,
        slips: sorted,
        net: r2(sorted.reduce((s, p) => s + p.net, 0)),
      };
    })
    .sort((a, b) => b.last.localeCompare(a.last));
}
