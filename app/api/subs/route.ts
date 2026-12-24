import { NextResponse, type NextRequest } from "next/server";
import { setSubMark } from "@/lib/extras-store";
import { closedKey, SUB_REMIND_DEFAULT, type SubStatus } from "@/lib/sub-reminders";
import { partyKey } from "@/lib/party";

/**
 * Segna un abbonamento "da disdire" o "da rivedere" (con i giorni di preavviso), o togli il segno;
 * "chiuso" (non parte più) ed "escluso" (non è una spesa fissa) lo tolgono da elenco, budget e previsione, "riapri" lo rimette.
 */
export async function POST(request: NextRequest) {
  const form = await request.formData();
  const url = new URL("/abbonamenti", request.url);
  try {
    const status = String(form.get("status") ?? "");
    const recKey = String(form.get("key") ?? "").slice(0, 200);
    if (status === "riapri" && /^(chiuso|escluso)\|/.test(recKey)) {
      await setSubMark(recKey, null);
      return NextResponse.redirect(url, 303);
    }
    const key = partyKey(String(form.get("party") ?? ""));
    if (!key) throw new Error("Abbonamento non valido");
    if (status === "chiuso" || status === "escluso") {
      if (!recKey.includes(":")) throw new Error("Spesa fissa non valida");
      const amount = Number(form.get("amount"));
      await setSubMark(closedKey({ key: recKey }, status), { status, remindDays: 0, at: new Date().toISOString(), party: String(form.get("party")).slice(0, 120), ...(status === "chiuso" && amount > 0 ? { amount } : {}) });
    } else if (status === "") {
      await setSubMark(key, null);
    } else {
      if (status !== "disdire" && status !== "rivedere") throw new Error("Stato non valido");
      const raw = String(form.get("remindDays") ?? "").trim();
      const remindDays = raw === "" ? SUB_REMIND_DEFAULT : Number(raw);
      if (!Number.isInteger(remindDays) || remindDays < 0 || remindDays > 30) throw new Error("Preavviso tra 0 e 30 giorni");
      await setSubMark(key, { status: status as SubStatus, remindDays, at: new Date().toISOString() });
    }
  } catch (e) {
    url.searchParams.set("error", (e instanceof Error ? e.message : String(e)).slice(0, 160));
  }
  return NextResponse.redirect(url, 303);
}
