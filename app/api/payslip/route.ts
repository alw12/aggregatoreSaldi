import { NextResponse, type NextRequest } from "next/server";
import { pdfTextItems } from "@/lib/pdf-text";
import { parsePayslip, pensionInflow, type Payslip } from "@/lib/payslip";
import { getPayslipSettings, listPayslips, removePayslip, savePayslip, savePayslipPdf, savePayslipSettings } from "@/lib/payslip-store";
import { getPensionFund, savePensionFund } from "@/lib/pension";

const MAX_BYTES = 3 * 1024 * 1024;
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

function back(request: NextRequest, params: Record<string, string> = {}) {
  const url = new URL("/stipendio", request.url);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  return NextResponse.redirect(url, 303);
}

/** Il fondo collegato prende come versamento mensile quello dell'ultimo cedolino (tuo + azienda + TFR). */
async function syncPensionFund(latest: Payslip | undefined) {
  const { pensionFundId } = await getPayslipSettings();
  if (!pensionFundId || !latest) return;
  const fund = await getPensionFund(pensionFundId);
  const inflow = pensionInflow(latest);
  if (!fund || inflow <= 0 || fund.monthly === inflow) return;
  await savePensionFund({ ...fund, monthly: inflow, updatedAt: new Date().toISOString() });
}

/** Cedolini: carica uno o più PDF (numeri letti e PDF salvato), elimina un mese, collega il fondo pensione. */
export async function POST(request: NextRequest) {
  const form = await request.formData();
  const action = String(form.get("action") ?? "import");

  if (action === "delete") {
    const month = String(form.get("month") ?? "");
    if (MONTH_RE.test(month)) await removePayslip(month);
    return back(request);
  }

  if (action === "link") {
    const id = String(form.get("pensionFundId") ?? "").trim() || null;
    if (id && !(await getPensionFund(id))) return back(request, { error: "Fondo pensione non trovato" });
    await savePayslipSettings({ pensionFundId: id });
    await syncPensionFund((await listPayslips()).at(-1));
    return back(request);
  }

  const files = form.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
  if (!files.length) return back(request, { error: "Scegli almeno un PDF" });
  const done: string[] = [];
  const failed: string[] = [];
  const noPdf: string[] = [];
  for (const file of files.slice(0, 24)) {
    try {
      if (file.size > MAX_BYTES) throw new Error("file troppo grande");
      const bytes = new Uint8Array(await file.arrayBuffer());
      const p = parsePayslip(pdfTextItems(bytes));
      await savePayslip(p);
      done.push(p.month);
      // Il PDF serve solo a rivederlo: se non si salva, i numeri restano comunque
      try {
        await savePayslipPdf(p.month, bytes);
      } catch {
        noPdf.push(file.name);
      }
    } catch (e) {
      failed.push(`${file.name}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  await syncPensionFund((await listPayslips()).at(-1));
  const params: Record<string, string> = {};
  if (done.length) params.ok = done.sort().join(",");
  const problems = [
    failed.length ? `Non letti: ${failed.join("; ")}` : "",
    noPdf.length ? `Letti ma PDF non salvato, non si potrà riaprire: ${noPdf.join(", ")}` : "",
  ].filter(Boolean);
  if (problems.length) params.error = problems.join(". ").slice(0, 500);
  return back(request, params);
}
