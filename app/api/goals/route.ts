import { NextResponse, type NextRequest } from "next/server";
import { getGoal, removeGoal, saveGoal } from "@/lib/goal-store";
import type { GoalLink } from "@/lib/goals";
import { parseNumber } from "@/lib/parse";

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

function back(request: NextRequest, params: Record<string, string> = {}) {
  const url = new URL("/obiettivi", request.url);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  return NextResponse.redirect(url, 303);
}

/** "manual", "cash", "net" o "account:<id>". */
function parseLink(raw: string): GoalLink | null {
  if (raw === "manual" || raw === "cash" || raw === "net") return { kind: raw };
  if (raw.startsWith("account:") && raw.length > 8) return { kind: "account", id: raw.slice(8, 200) };
  return null;
}

/** Obiettivi di risparmio: aggiungi, modifica, aggiorna quanto hai messo da parte, elimina. */
export async function POST(request: NextRequest) {
  const form = await request.formData();
  const action = String(form.get("action") ?? "save");
  const id = String(form.get("id") ?? "").trim();

  if (action === "delete") {
    if (id) await removeGoal(id);
    return back(request);
  }
  if (action === "saved") {
    const g = id ? await getGoal(id) : null;
    const saved = parseNumber(form.get("saved"));
    if (!g) return back(request, { error: "Obiettivo non trovato" });
    if (saved === null || Number.isNaN(saved) || saved < 0) return back(request, { error: "Importo non valido" });
    await saveGoal({ ...g, saved, updatedAt: new Date().toISOString() });
    return back(request);
  }

  const name = String(form.get("name") ?? "").trim().slice(0, 80);
  const target = parseNumber(form.get("target"));
  const deadline = String(form.get("deadline") ?? "").trim() || null;
  const link = parseLink(String(form.get("link") ?? "manual"));
  const saved = parseNumber(form.get("saved"));
  const monthly = parseNumber(form.get("monthly"));
  const note = String(form.get("note") ?? "").trim().slice(0, 200) || null;

  if (!name) return back(request, { error: "Scrivi il nome dell’obiettivo" });
  if (target === null || Number.isNaN(target) || target <= 0) return back(request, { error: "Traguardo non valido" });
  if (deadline && !MONTH_RE.test(deadline)) return back(request, { error: "Mese della scadenza non valido" });
  if (!link) return back(request, { error: "Collegamento non valido" });
  if (Number.isNaN(saved) || (saved !== null && saved < 0)) return back(request, { error: "Già messo da parte non valido" });
  if (Number.isNaN(monthly) || (monthly !== null && monthly < 0)) return back(request, { error: "Importo al mese non valido" });

  const existing = id ? await getGoal(id) : null;
  await saveGoal({
    id: existing?.id ?? crypto.randomUUID(),
    name,
    target,
    deadline,
    link,
    saved: saved ?? existing?.saved ?? 0,
    monthly: monthly || null,
    note,
    updatedAt: new Date().toISOString(),
  });
  return back(request);
}
