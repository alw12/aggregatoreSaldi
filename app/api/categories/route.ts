import { NextResponse, type NextRequest } from "next/server";
import { CATEGORIES, compilePattern, customKey, isCategory, type CategoryKey, type PatternRule } from "@/lib/categories";
import { listCustomCategories, removeCustomCategory, removePattern, saveCustomCategory, savePattern, setCatRule } from "@/lib/cat-store";
import { loadMovements } from "@/lib/transactions";
import { todayRome } from "@/lib/history";

/**
 * Categorie: correzione per tutta una controparte (category "auto" la toglie), regole con i jolly
 * (`pattern-add`, `pattern-remove`) e categorie personalizzate (`custom-add`, `custom-remove`).
 */
export async function POST(request: NextRequest) {
  const form = await request.formData();
  const action = String(form.get("action") ?? "rule");
  const url = new URL(form.get("back") === "altro" ? "/categorie/altro" : "/categorie", request.url);
  const fail = (error: string) => {
    url.searchParams.set("error", error);
    return NextResponse.redirect(url, 303);
  };
  await listCustomCategories();

  if (action === "pattern-add") {
    const pattern = String(form.get("pattern") ?? "").trim().slice(0, 120);
    const field = form.get("field") === "descrizione" ? "descrizione" : "controparte";
    const category = String(form.get("category") ?? "");
    if (!pattern) return fail("Scrivi il nome o il pattern, es. Bim*");
    if (!compilePattern(pattern, field)) return fail("Pattern non valido: controlla l’espressione tra le barre");
    if (!isCategory(category)) return fail("Categoria non valida");
    const past = form.get("past") === "on";
    const rule: PatternRule = { id: crypto.randomUUID().slice(0, 12), pattern, field, category, since: past ? null : todayRome(), createdAt: new Date().toISOString() };
    const moves = past ? ((await loadMovements(null).catch(() => null))?.moves ?? []) : [];
    const dropped = await savePattern(rule, past, moves);
    url.searchParams.set("ok", dropped ? `regola:${dropped}` : "regola");
    return NextResponse.redirect(url, 303);
  }
  if (action === "pattern-remove") {
    await removePattern(String(form.get("id") ?? "").slice(0, 40));
    url.searchParams.set("ok", "tolta");
    return NextResponse.redirect(url, 303);
  }
  if (action === "custom-add") {
    const label = String(form.get("label") ?? "").replace(/\s+/g, " ").trim().slice(0, 30);
    if (!label) return fail("Scrivi il nome della categoria");
    const key = customKey(label);
    if (Object.values(CATEGORIES).some((c) => c.label.toLowerCase() === label.toLowerCase())) return fail("C’è già una categoria con questo nome");
    const used = Object.keys(CATEGORIES).filter((k) => k.startsWith("x_")).length;
    await saveCustomCategory(key, { label, color: (used % 8) + 1 });
    url.searchParams.set("ok", "categoria");
    return NextResponse.redirect(url, 303);
  }
  if (action === "custom-remove") {
    const key = String(form.get("key") ?? "");
    if (!key.startsWith("x_")) return fail("Si possono togliere solo le categorie personalizzate");
    await removeCustomCategory(key as CategoryKey);
    url.searchParams.set("ok", "tolta");
    return NextResponse.redirect(url, 303);
  }

  const key = String(form.get("key") ?? "").trim().slice(0, 40);
  // "Torna automatica" ha un suo pulsante: nello stesso modulo c'è anche la scelta della categoria
  const category = form.get("reset") ? "auto" : String(form.get("category") ?? "");
  const party = String(form.get("party") ?? "").slice(0, 120);
  if (party) url.searchParams.set("p", party);
  if (!key || (category !== "auto" && !isCategory(category))) return fail("Categoria non valida");
  await setCatRule(key, category === "auto" ? null : category);
  url.searchParams.set("ok", category === "auto" ? "auto" : "1");
  return NextResponse.redirect(url, 303);
}
