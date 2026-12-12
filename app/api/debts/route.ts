import { NextResponse, type NextRequest } from "next/server";
import { getAlternatives, getDebt, removeDebt, saveAlternatives, saveDebt } from "@/lib/debts";
import { loanStatus, validateContract, type LoanContract } from "@/lib/loan";
import { parseNumber } from "@/lib/parse";
import { todayRome } from "@/lib/history";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function back(request: NextRequest, params: Record<string, string> = {}) {
  const url = new URL("/debiti", request.url);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  return NextResponse.redirect(url, 303);
}

export async function POST(request: NextRequest) {
  const form = await request.formData();
  const action = String(form.get("action") ?? "save");
  const id = String(form.get("id") ?? "").trim();

  if (action === "delete") {
    if (id) await removeDebt(id);
    return back(request);
  }

  // Estinzioni parziali già fatte: entrano nel piano d'ammortamento
  if (action === "prepay" || action === "unprepay") {
    const d = id ? await getDebt(id) : null;
    if (!d?.loan) return back(request, { error: "Prima inserisci i numeri del contratto" });
    let prepayments = d.loan.prepayments ?? [];
    if (action === "prepay") {
      const date = String(form.get("date") ?? "");
      const amount = parseNumber(form.get("amount"));
      const mode: "rata" | "durata" = form.get("mode") === "durata" ? "durata" : "rata";
      if (!DATE_RE.test(date)) return back(request, { error: "Data dell’estinzione non valida" });
      if (amount === null || Number.isNaN(amount) || amount <= 0) return back(request, { error: "Importo dell’estinzione non valido" });
      prepayments = [...prepayments, { date, amount, mode }].sort((a, b) => a.date.localeCompare(b.date));
    } else {
      const i = Number(form.get("index"));
      prepayments = prepayments.filter((_, k) => k !== i);
    }
    await saveDebt({ ...d, loan: { ...d.loan, prepayments }, updatedAt: new Date().toISOString() });
    return back(request);
  }

  // Rendimenti attesi delle alternative (estinguere o investire)
  if (action === "alternatives") {
    const alts = (await getAlternatives()).map((a) => {
      const gross = parseNumber(form.get(`gross:${a.key}`));
      return gross === null || Number.isNaN(gross) || gross < -50 || gross > 50 ? a : { ...a, gross };
    });
    await saveAlternatives(alts);
    return back(request);
  }

  const name = String(form.get("name") ?? "").trim();
  let amount = parseNumber(form.get("amount"));
  const dueDate = String(form.get("dueDate") ?? "").trim() || null;
  const note = String(form.get("note") ?? "").trim().slice(0, 300) || null;
  const rate = parseNumber(form.get("rate"));
  const installment = parseNumber(form.get("installment"));
  const wantsAutoPay = form.get("autoPay") === "on";

  if (!name) return back(request, { error: "Scrivi a chi o per cosa è il debito" });
  if ((amount === null && form.get("loanCapital") === null) || Number.isNaN(amount) || (amount !== null && amount < 0)) return back(request, { error: "Importo non valido" });
  if (Number.isNaN(rate) || (rate !== null && (rate < 0 || rate > 100))) return back(request, { error: "TAEG non valido" });
  if (Number.isNaN(installment) || (installment !== null && installment < 0)) return back(request, { error: "Rata non valida" });
  if (wantsAutoPay && !installment && !form.get("loanInstallment")) return back(request, { error: "Per scalare la rata in automatico serve la rata mensile" });
  if (dueDate && (!DATE_RE.test(dueDate) || Number.isNaN(Date.parse(dueDate)))) return back(request, { error: "Scadenza non valida" });

  // Numeri del contratto: o tutti i principali, o nessuno
  const num = (k: string) => {
    const v = parseNumber(form.get(k));
    return v === null || Number.isNaN(v) ? null : v;
  };
  const capital = num("loanCapital");
  let loan: LoanContract | null = null;
  const existing = id ? await getDebt(id) : null;
  if (capital !== null) {
    const dueDay = num("loanDueDay");
    loan = {
      capital,
      months: Math.round(num("loanMonths") ?? 0),
      installment: num("loanInstallment") ?? 0,
      collectionFee: num("loanFee") ?? 0,
      firstDue: String(form.get("loanFirstDue") ?? ""),
      dueDay: dueDay === null ? null : Math.round(dueDay),
      declaredTaeg: num("loanTaeg"),
      insurancePremium: num("loanPremium"),
      insuranceFee: num("loanPremiumFee"),
      insuranceRefundCost: num("loanRefundCost"),
      prepayments: existing?.loan?.prepayments ?? [],
    };
    const bad = validateContract(loan);
    if (bad) return back(request, { error: bad, ...(id ? { edit: id } : {}) });
  }
  // Senza importo, con il contratto: la somma delle rate che restano (come scritto sull'estratto conto)
  if (amount === null) {
    if (!loan) return back(request, { error: "Importo non valido" });
    amount = loanStatus(loan, todayRome()).installmentsLeft;
  }
  // La rata riconosciuta sul conto è l'addebito vero: rata base più spese d'incasso
  const charged = installment || (loan ? Math.round((loan.installment + loan.collectionFee) * 100) / 100 : null);

  // Contano le rate da oggi: l'importo appena scritto include già quelle passate.
  // I mesi già scalati restano, così una rata non viene tolta due volte
  const prev = existing?.autoPay ?? null;
  const today = todayRome();
  const autoPay = !wantsAutoPay
    ? null
    : prev
      ? { ...prev, since: existing!.amount !== amount || existing!.installment !== charged ? today : prev.since }
      : { since: today, paid: [], last: null };
  await saveDebt({
    id: existing?.id ?? crypto.randomUUID(),
    name,
    amount,
    dueDate,
    note,
    rate,
    installment: charged || null,
    autoPay,
    loan,
    updatedAt: new Date().toISOString(),
  });
  return back(request);
}
