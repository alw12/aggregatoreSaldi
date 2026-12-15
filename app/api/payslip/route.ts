import { NextResponse, type NextRequest } from "next/server";
import { pdfTextItems } from "@/lib/pdf-text";
import { parsePayslip, PAYSLIP_ID_RE, payslipId, pensionInflow, regularSlips, type Payslip } from "@/lib/payslip";
import { getPayslipSettings, listPayslips, removePayslip, savePayslip, savePayslipPdf, savePayslipSettings } from "@/lib/payslip-store";
import { getPensionFund, savePensionFund } from "@/lib/pension";

const MAX_BYTES = 3 * 1024 * 1024;

function back(request: NextRequest, params: Record<string, string> = {}) {
  const url = new URL("/stipendio", request.url);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  return NextResponse.redirect(url, 303);
}

/** Il fondo collegato prende come versamento mensile quello dell'ultimo cedolino del mese (tuo + azienda + TFR; non la tredicesima). */
async function syncPensionFund(latest: Payslip | undefined) {
  const { pensionFundId } = await getPayslipSettings();
  if (!pensionFundId || !latest) return;
  const fund = await getPensionFund(pensionFundId);
  const inflow = pensionInflow(latest);
  if (!fund || inflow <= 0 || fund.monthly === inflow) return;
  await savePensionFund({ ...fund, monthly: inflow, updatedAt: new Date().toISOString() });
}

/** Cedolini: carica uno o più PDF (numeri letti e PDF salvato), elimina un cedolino, collega il fondo pensione. */
export async function POST(request: NextRequest) {
  const form = await request.formData();
  const action = String(form.get("action") ?? "import");

  if (action === "delete") {
    // "month" è il payslipId: il mese, o il mese con -13/-14 per tredicesima e quattordicesima
    const id = String(form.get("month") ?? "");
    if (PAYSLIP_ID_RE.test(id)) await removePayslip(id);
    return back(request);
  }

  if (action === "link") {
    const id = String(form.get("pensionFundId") ?? "").trim() || null;
    if (id && !(await getPensionFund(id))) return back(request, { error: "Fondo pensione non trovato" });
    await savePayslipSettings({ pensionFundId: id });
    await syncPensionFund(regularSlips(await listPayslips()).at(-1));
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
      done.push(payslipId(p));
      // Il PDF serve solo a rivederlo: se non si salva, i numeri restano comunque
      try {
        await savePayslipPdf(payslipId(p), bytes);
      } catch {
        noPdf.push(file.name);
      }
    } catch (e) {
      failed.push(`${file.name}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  await syncPensionFund(regularSlips(await listPayslips()).at(-1));
  const params: Record<string, string> = {};
  if (done.length) params.ok = done.sort().join(",");
  const problems = [
    failed.length ? `Non letti: ${failed.join("; ")}` : "",
    noPdf.length ? `Letti ma PDF non salvato, non si potrà riaprire: ${noPdf.join(", ")}` : "",
  ].filter(Boolean);
  if (problems.length) params.error = problems.join(". ").slice(0, 500);
  return back(request, params);
}
