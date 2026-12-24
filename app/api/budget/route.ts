import { listCustomCategories } from "@/lib/cat-store";
import { NextResponse, type NextRequest } from "next/server";
import { CATEGORIES, isCategory, type CategoryKey } from "@/lib/categories";
import { getBudget, saveBudget } from "@/lib/budget-store";
import type { BudgetSettings } from "@/lib/budget";
import { parseNumber } from "@/lib/parse";
import { MAX_START, periodOf } from "@/lib/period";
import { applyLimits, keepGlide } from "@/lib/limit-plan";
import { todayRome } from "@/lib/history";
import { microCfg } from "@/lib/anomalies";
import { payPeriod } from "@/lib/pay-period";
import { loadMovements } from "@/lib/transactions";

function back(request: NextRequest, params: Record<string, string> = {}) {
  const url = new URL("/budget", request.url);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  return NextResponse.redirect(url, 303);
}

/** Obiettivo di risparmio, tetti per categoria e giorno d'inizio del mese: campo vuoto o 0 = nessun limite. */
export async function POST(request: NextRequest) {
  const form = await request.formData();
  // Solo il conto per i mesi di autonomia (la scheda in Budget): il resto resta com'è
  if (form.get("section") === "runway") {
    const account = String(form.get("runwayAccount") ?? "").slice(0, 200) || null;
    await saveBudget({ ...(await getBudget()), runwayAccount: account });
    return back(request, { ok: "1" });
  }
  // I tetti proposti che hai spuntato: gli altri e il resto delle impostazioni restano com'erano
  if (form.get("section") === "tetti") {
    await listCustomCategories();
    const chosen: BudgetSettings["limits"] = {};
    for (const key of form.getAll("take").map(String)) {
      const v = parseNumber(form.get(`new_${key}`));
      if (!isCategory(key) || v === null || !(v > 0)) return back(request, { error: "Tetto non valido" });
      chosen[key] = Math.round(v * 100) / 100;
    }
    if (!Object.keys(chosen).length) return back(request, { error: "Scegli almeno un tetto" });
    const b = await getBudget();
    await saveBudget(applyLimits(b, chosen, periodOf(todayRome(), payPeriod(b, (await loadMovements(null).catch(() => null))?.moves ?? []))));
    return back(request, { ok: "1" });
  }
  const goal = parseNumber(form.get("goal"));
  if (Number.isNaN(goal) || (goal !== null && goal < 0)) return back(request, { error: "Obiettivo non valido" });
  await listCustomCategories(); // anche le categorie personalizzate possono avere un tetto
  const limits: BudgetSettings["limits"] = {};
  for (const key of Object.keys(CATEGORIES) as CategoryKey[]) {
    const v = parseNumber(form.get(`limit_${key}`));
    if (Number.isNaN(v) || (v !== null && v < 0)) return back(request, { error: `Budget non valido per ${CATEGORIES[key].label}` });
    if (v) limits[key] = Math.round(v * 100) / 100;
  }
  const start = parseNumber(form.get("startDay"));
  if (Number.isNaN(start) || (start !== null && (!Number.isInteger(start) || start < 1 || start > MAX_START))) {
    return back(request, { error: `Il mese può cominciare da un giorno tra 1 e ${MAX_START}` });
  }
  // Il conto dell'autonomia si sceglie da un'altra parte: si tiene quello salvato
  const before = await getBudget();
  const { runwayAccount, micro: savedMicro } = before;
  const mc = parseNumber(form.get("microCount"));
  const mm = parseNumber(form.get("microMax"));
  const md = parseNumber(form.get("microDays"));
  const micro = form.has("microCount") ? microCfg({ count: mc ?? undefined, max: mm ?? undefined, days: md ?? undefined }) : (savedMicro ?? null);
  await saveBudget({ goal: goal || null, limits, startDay: start && start > 1 ? start : null, startWeekend: form.get("startWeekend") === "on", runwayAccount: runwayAccount ?? null, micro, glide: keepGlide(before, limits) });
  return back(request, { ok: "1" });
}
