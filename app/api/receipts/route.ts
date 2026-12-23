import { NextResponse, type NextRequest } from "next/server";
import { listReceipts, removeReceipt, saveReceipt } from "@/lib/receipt-store";
import { newReceipt, receiptsByMove } from "@/lib/receipts";
import { MAX_PHOTO } from "@/lib/receipt-limits";
import { findMovement } from "@/lib/transactions";
import { todayRome } from "@/lib/history";

/** Scontrino di una spesa: foto, cosa hai comprato, garanzia e reso (`save`), oppure via tutto (`delete`). */
export async function POST(request: NextRequest) {
  const form = await request.formData();
  const url = new URL("/scontrini", request.url);
  const go = (params: Record<string, string>) => {
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    return NextResponse.redirect(url, 303);
  };
  const moveId = String(form.get("moveId") ?? "").slice(0, 200);
  const fail = (error: string) => go({ ...(moveId ? { m: moveId } : {}), error });
  try {
    if (form.get("action") === "delete") {
      await removeReceipt(String(form.get("id") ?? ""));
      return go({ ok: "tolto" });
    }
    const m = await findMovement(moveId);
    if (!m || m.amount >= 0) return fail("Spesa non trovata: riaprila da Movimenti");
    const months = Number(form.get("warranty") || 0);
    const days = Number(form.get("return") || 0);
    if (!Number.isInteger(months) || months < 0 || months > 240) return fail("Garanzia tra 0 e 240 mesi");
    if (!Number.isInteger(days) || days < 0 || days > 365) return fail("Reso tra 0 e 365 giorni");
    const raw = String(form.get("photo") ?? "");
    // Solo JPEG veri, come li prepara il browser: /9j/ sono i primi byte in base64
    const photo = raw.match(/^data:image\/jpeg;base64,(\/9j\/[A-Za-z0-9+/]+=*)$/)?.[1] ?? null;
    if (raw && (!photo || photo.length > MAX_PHOTO)) return fail("Foto non valida: riprova");
    const old = receiptsByMove([m], await listReceipts()).get(m.id);
    if (!photo && !old && !months && !days) return fail("Aggiungi una foto, una garanzia o un reso");
    const what = String(form.get("what") ?? "").replace(/\s+/g, " ").trim().slice(0, 60) || null;
    await saveReceipt(newReceipt(old?.id ?? crypto.randomUUID(), m, { what, photo: !!photo || !!old?.photo, warrantyMonths: months || null, returnDays: days || null }, new Date().toISOString()), photo, todayRome());
    return go({ ok: "1" });
  } catch (e) {
    return fail((e instanceof Error ? e.message : "Non salvato").slice(0, 160));
  }
}
