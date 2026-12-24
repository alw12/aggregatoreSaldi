import { NextResponse, type NextRequest } from "next/server";
import { findMovement } from "@/lib/transactions";
import { addTag, removeTag, renameTag, setOneOffTag, setTagCategory } from "@/lib/tag-store";
import { isCategory } from "@/lib/categories";
import { listCustomCategories } from "@/lib/cat-store";
import { EXCLUDE_TAG, ONE_OFF_TAG, STORNO_TAG } from "@/lib/analysis";

/** Solo indirizzi interni del sito, per tornare alla pagina da cui si è partiti. */
const backTo = (v: FormDataEntryValue | null, fallback: string) => {
  const s = String(v ?? "");
  return s.startsWith("/") && !s.startsWith("//") ? s : fallback;
};

/**
 * Etichette dei movimenti: `add` (id, tag), `remove` (id, tag), `rename` (tag, to) e `delete` (tag);
 * `count` (id, mode) sceglie come contare un movimento: "normale", "una-tantum" o "non-contare".
 * Dopo, si torna a `back` (Movimenti o Etichette) con l'esito.
 */
export async function POST(request: NextRequest) {
  const form = await request.formData();
  const action = String(form.get("action") ?? "");
  const id = String(form.get("id") ?? "").slice(0, 200);
  const tag = String(form.get("tag") ?? "").slice(0, 100);
  let back = backTo(form.get("back"), "/etichette");
  let error: string | null = null;
  try {
    if (action === "add") {
      // Il movimento serve intero (impronta, data): dalla cache, senza nuove letture dalla banca
      const m = await findMovement(id);
      if (!m) throw new Error("Movimento non trovato: ricarica la pagina");
      await addTag(m, tag);
    } else if (action === "count") {
      const mode = String(form.get("mode") ?? "");
      const m = await findMovement(id);
      if (!m) throw new Error("Movimento non trovato: ricarica la pagina");
      for (const t of [ONE_OFF_TAG, EXCLUDE_TAG, STORNO_TAG]) await removeTag(id, t);
      if (mode === "una-tantum") await addTag(m, ONE_OFF_TAG);
      else if (mode === "non-contare") await addTag(m, EXCLUDE_TAG);
      else if (mode !== "normale") throw new Error("Scelta non valida");
    } else if (action === "remove") {
      await removeTag(id, tag);
    } else if (action === "rename") {
      const to = String(form.get("to") ?? "").slice(0, 100);
      await renameTag(tag, to);
      back = `/etichette?t=${encodeURIComponent(to.replace(/\s+/g, " ").trim())}`;
    } else if (action === "oneoff") {
      // Le spese con questa etichetta contano nei totali ma non in medie, spesa abituale e avvisi del budget
      await setOneOffTag(tag, form.get("on") === "1");
      back = `/etichette?t=${encodeURIComponent(tag)}`;
    } else if (action === "category") {
      // I movimenti con questa etichetta vanno in questa categoria ("" = torna a decidere il negozio)
      await listCustomCategories();
      const category = String(form.get("category") ?? "");
      if (category && !isCategory(category)) throw new Error("Categoria non valida");
      await setTagCategory(tag, category || null);
      back = `/etichette?t=${encodeURIComponent(tag)}`;
    } else if (action === "delete") {
      await renameTag(tag, null);
      back = "/etichette?ok=deleted";
    } else {
      throw new Error("Azione non valida");
    }
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }
  const url = new URL(back, request.url);
  if (error) url.searchParams.set("error", error.slice(0, 160));
  return NextResponse.redirect(url, 303);
}
