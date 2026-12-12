import { NextResponse, type NextRequest } from "next/server";
import { setSubMark } from "@/lib/extras-store";
import { SUB_REMIND_DEFAULT, type SubStatus } from "@/lib/sub-reminders";
import { partyKey } from "@/lib/party";

/** Segna un abbonamento "da disdire" o "da rivedere" (con i giorni di preavviso), o togli il segno. */
export async function POST(request: NextRequest) {
  const form = await request.formData();
  const url = new URL("/abbonamenti", request.url);
  try {
    const key = partyKey(String(form.get("party") ?? ""));
    if (!key) throw new Error("Abbonamento non valido");
    const status = String(form.get("status") ?? "");
    if (status === "") {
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
