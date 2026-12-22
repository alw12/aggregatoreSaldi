import { NextResponse, type NextRequest } from "next/server";
import { removeSaving, saveSaving } from "@/lib/extras-store";
import { validateSaving } from "@/lib/savings-log";
import { parseNumber } from "@/lib/parse";
import { todayRome } from "@/lib/history";

/** Registro dei risparmi: `add` (azione, da quando, risparmio all'anno o al mese) e `remove`. */
export async function POST(request: NextRequest) {
  const form = await request.formData();
  const action = String(form.get("action") ?? "add");
  const url = new URL("/bilancio/anno", request.url);
  url.hash = "risparmi";
  try {
    if (action === "remove") {
      await removeSaving(String(form.get("id") ?? ""));
    } else if (action === "add") {
      const amount = parseNumber(form.get("amount"));
      const per = String(form.get("per") ?? "anno");
      if (amount === null || Number.isNaN(amount)) throw new Error("Scrivi quanto risparmi");
      const a = {
        id: crypto.randomUUID(),
        action: String(form.get("what") ?? "").trim().slice(0, 120),
        date: String(form.get("date") ?? "").trim() || todayRome(),
        yearly: Math.round((per === "mese" ? amount * 12 : amount) * 100) / 100,
        note: String(form.get("note") ?? "").trim().slice(0, 200) || null,
        createdAt: new Date().toISOString(),
      };
      const err = validateSaving(a);
      if (err) throw new Error(err);
      await saveSaving(a);
    } else {
      throw new Error("Azione non valida");
    }
    url.searchParams.set("ok", "1");
  } catch (e) {
    url.searchParams.set("error", (e instanceof Error ? e.message : String(e)).slice(0, 160));
  }
  return NextResponse.redirect(url, 303);
}
