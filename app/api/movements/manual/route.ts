import { NextResponse, type NextRequest } from "next/server";
import { addManualMove, SameMoveError } from "@/lib/add-move";
import { isCategory, type CategoryKey } from "@/lib/categories";
import { listCustomCategories, loadCatOpts } from "@/lib/cat-store";
import { listDebts } from "@/lib/debts";
import { todayRome } from "@/lib/history";
import { getManualAccount, saveManualAccount } from "@/lib/manual";
import { getManualMove, removeManualMove } from "@/lib/manual-moves";
import { LOAD_DAYS } from "@/lib/move-archive";
import { parseNumber } from "@/lib/parse";

/** Una spesa o un'entrata scritta a mano (`add`), o annullata appena scritta (`undo`, rimette a posto il saldo). */
export async function POST(request: NextRequest) {
  const form = await request.formData();
  const str = (k: string) => String(form.get(k) ?? "").replace(/\s+/g, " ").trim();
  const url = new URL("/aggiungi", request.url);
  const go = (params: Record<string, string>) => {
    for (const [k, v] of Object.entries(params)) if (v) url.searchParams.set(k, v);
    return NextResponse.redirect(url, 303);
  };
  // Con un errore il modulo torna com'era
  const fail = (error: string, extra: Record<string, string> = {}) =>
    go({ error, importo: str("amount"), dove: str("party").slice(0, 80), data: str("date"), conto: str("account") || "nessuno", tipo: str("kind"), cat: str("category"), nota: str("note").slice(0, 140), ...extra });
  try {
    if (form.get("action") === "undo") {
      const m = await getManualMove(str("id"));
      if (!m) return go({ error: "Movimento non trovato" });
      await removeManualMove(m.id);
      const acc = m.balanceOf ? await getManualAccount(m.balanceOf) : null;
      if (acc) await saveManualAccount({ ...acc, amount: Math.round((acc.amount - m.amount) * 100) / 100, updatedAt: new Date().toISOString() });
      return go({ ok: "annullata" });
    }
    await listCustomCategories();
    const today = todayRome();
    const value = parseNumber(form.get("amount"));
    if (value === null || !(value > 0)) return fail("Scrivi un importo, per esempio 12,50");
    const party = str("party").slice(0, 80);
    if (!party) return fail("Scrivi dove o da chi");
    const date = str("date") || today;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || new Date(`${date}T00:00:00Z`).toJSON()?.slice(0, 10) !== date) return fail("Data non valida");
    if (date > today) return fail("La data è nel futuro: per una spesa che deve arrivare usa Scadenze");
    if (Date.parse(today) - Date.parse(date) > LOAD_DAYS * 86_400_000) return fail("La data è troppo indietro: al massimo 13 mesi fa");
    const income = str("kind") === "in";
    const category = str("category");
    if (category && !isCategory(category)) return fail("Categoria non valida");
    const account = str("account") ? await getManualAccount(str("account")) : null;
    if (str("account") && !account) return fail("Conto non trovato");
    const { move } = await addManualMove(
      { date, amount: Math.round((income ? value : -value) * 100) / 100, party, kind: income ? "in" : "out", account, updateBalance: !!account, note: str("note") || undefined, category: !income && category ? (category as CategoryKey) : undefined, twice: form.get("twice") === "1" },
      () => listDebts().then(loadCatOpts),
    );
    return go({ ok: move.id });
  } catch (e) {
    if (e instanceof SameMoveError) return fail(`${e.message}: se è un’altra, salvala di nuovo.`, { doppio: "1" });
    return fail((e instanceof Error ? e.message : "Non salvato").slice(0, 160));
  }
}
