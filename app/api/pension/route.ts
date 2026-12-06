import { NextResponse, type NextRequest } from "next/server";
import {
  getPensionFund,
  removePensionFund,
  removePublicPension,
  savePensionFund,
  savePensionSettings,
  savePublicPension,
} from "@/lib/pension";
import { parseNumber } from "@/lib/parse";
import { todayRome } from "@/lib/history";

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function back(request: NextRequest, params: Record<string, string> = {}) {
  const url = new URL("/pensione", request.url);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  return NextResponse.redirect(url, 303);
}

/** Fondi pensione (aggiungi, modifica, elimina) e stima della pensione pubblica. */
export async function POST(request: NextRequest) {
  const form = await request.formData();
  const action = String(form.get("action") ?? "save");
  const id = String(form.get("id") ?? "").trim();
  const note = String(form.get("note") ?? "").trim().slice(0, 300) || null;

  if (action === "delete") {
    if (id) await removePensionFund(id);
    return back(request);
  }

  if (action === "delete-public") {
    await removePublicPension();
    return back(request);
  }

  if (action === "save-settings") {
    const birthDate = String(form.get("birthDate") ?? "").trim() || null;
    const retireAge = Number(String(form.get("retireAge") ?? "").trim());
    if (birthDate && (!DATE_RE.test(birthDate) || Number.isNaN(Date.parse(birthDate)) || birthDate > todayRome())) {
      return back(request, { error: "Data di nascita non valida" });
    }
    if (!Number.isInteger(retireAge) || retireAge < 50 || retireAge > 75) return back(request, { error: "Età di pensionamento tra 50 e 75 anni" });
    await savePensionSettings({ birthDate, retireAge });
    return back(request);
  }

  if (action === "save-public") {
    const monthly = parseNumber(form.get("monthly"));
    const from = String(form.get("from") ?? "").trim();
    if (monthly === null || Number.isNaN(monthly) || monthly < 0) return back(request, { error: "Assegno mensile non valido" });
    if (!MONTH_RE.test(from)) return back(request, { error: "Mese di inizio non valido" });
    const gross = String(form.get("gross") ?? "gross") !== "net";
    const earlyMonthly = parseNumber(form.get("earlyMonthly"));
    const earlyFrom = String(form.get("earlyFrom") ?? "").trim();
    if (Number.isNaN(earlyMonthly) || (earlyMonthly !== null && earlyMonthly <= 0)) return back(request, { error: "Assegno della pensione anticipata non valido" });
    if ((earlyMonthly === null) !== !earlyFrom) return back(request, { error: "Per la pensione anticipata servono sia l’assegno sia da quando" });
    if (earlyFrom && !MONTH_RE.test(earlyFrom)) return back(request, { error: "Mese della pensione anticipata non valido" });
    if (earlyFrom && earlyFrom >= from) return back(request, { error: "La pensione anticipata deve iniziare prima di quella di vecchiaia" });
    const early = earlyMonthly !== null && earlyFrom ? { monthly: earlyMonthly, from: earlyFrom } : null;
    await savePublicPension({ monthly, gross, from, early, note, updatedAt: new Date().toISOString() });
    return back(request);
  }

  const name = String(form.get("name") ?? "").trim().slice(0, 120);
  const value = parseNumber(form.get("value"));
  const contributed = parseNumber(form.get("contributed"));
  const monthly = parseNumber(form.get("monthly"));
  const asOf = String(form.get("asOf") ?? "").trim() || todayRome();

  if (!name) return back(request, { error: "Scrivi il nome del fondo" });
  if (value === null || Number.isNaN(value) || value < 0) return back(request, { error: "Valore della posizione non valido" });
  if (Number.isNaN(contributed) || (contributed !== null && contributed < 0)) return back(request, { error: "Totale versato non valido" });
  if (Number.isNaN(monthly) || (monthly !== null && monthly < 0)) return back(request, { error: "Versamento mensile non valido" });
  if (!DATE_RE.test(asOf) || Number.isNaN(Date.parse(asOf))) return back(request, { error: "Data non valida" });
  if (asOf > todayRome()) return back(request, { error: "La data non può essere nel futuro" });

  const existing = id ? await getPensionFund(id) : null;
  await savePensionFund({
    id: existing?.id ?? crypto.randomUUID(),
    name,
    value,
    contributed,
    monthly: monthly || null,
    asOf,
    note,
    updatedAt: new Date().toISOString(),
  });
  return back(request);
}
