import { NextResponse, type NextRequest } from "next/server";
import { loadMovements } from "@/lib/transactions";
import { getCredit, newCredit, removeCredit, saveCredit } from "@/lib/credit-store";
import { parseNumber } from "@/lib/parse";
import { todayRome } from "@/lib/history";

const backTo = (v: FormDataEntryValue | null, fallback: string) => {
  const s = String(v ?? "");
  return s.startsWith("/") && !s.startsWith("//") ? s : fallback;
};

/**
 * Soldi da ricevere: `add` (persona, importo, data o id del movimento, nota), `close` (restituiti, segnato a
 * mano), `reopen` e `delete`. Dopo si torna a `back` con l'esito.
 */
export async function POST(request: NextRequest) {
  const form = await request.formData();
  const action = String(form.get("action") ?? "");
  const id = String(form.get("id") ?? "").slice(0, 200);
  const back = backTo(form.get("back"), "/crediti");
  let error: string | null = null;
  try {
    if (action === "add") {
      const person = String(form.get("person") ?? "").trim();
      if (!person) throw new Error("Scrivi per chi l’hai anticipata");
      const amount = parseNumber(form.get("amount"));
      if (Number.isNaN(amount) || (amount !== null && amount <= 0)) throw new Error("Importo non valido");
      const moveId = String(form.get("moveId") ?? "");
      const m = moveId ? ((await loadMovements(null)).moves.find((x) => x.id === moveId) ?? null) : null;
      if (moveId && !m) throw new Error("Movimento non trovato: ricarica la pagina");
      if (!m && amount === null) throw new Error("Scrivi l’importo");
      const date = String(form.get("date") ?? "");
      await saveCredit(newCredit(person, amount, m, /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : todayRome(), String(form.get("note") ?? "")));
    } else if (action === "close" || action === "reopen") {
      const c = await getCredit(id);
      if (!c) throw new Error("Non trovato");
      await saveCredit({ ...c, closed: action === "close" ? { date: todayRome(), how: "manual" } : null });
    } else if (action === "delete") {
      await removeCredit(id);
    } else {
      throw new Error("Azione non valida");
    }
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }
  const url = new URL(back, request.url);
  if (error) url.searchParams.set("error", error.slice(0, 160));
  else if (action === "add") url.searchParams.set("ok", "credito");
  return NextResponse.redirect(url, 303);
}
