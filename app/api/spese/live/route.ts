import { NextResponse, type NextRequest } from "next/server";
import { checkBearer } from "@/lib/token";
import { liveToken, notifyLivePayment } from "@/lib/spend-alerts";
import { parseAmount } from "@/lib/spend-notify";

const text = (v: unknown, n: number) => (typeof v === "string" || typeof v === "number" ? String(v).replace(/\s+/g, " ").trim().slice(0, n) : "");

/**
 * Pagamento in tempo reale dal telefono: l'automazione "Transazione" di Comandi su iPhone (Wallet / Apple Pay)
 * manda `{ importo, esercente, carta?, luogo? }` con `Authorization: Bearer <token della pagina Avvisi>`.
 * Accetta anche i nomi inglesi amount, merchant, card, place.
 */
export async function POST(request: NextRequest) {
  const check = await checkBearer(request.headers.get("authorization"), (await liveToken()) ?? undefined);
  if (check !== "ok") {
    await new Promise((r) => setTimeout(r, 1500));
    return check === "not-configured"
      ? NextResponse.json({ error: "APP_PASSWORD o AUTH_SECRET non impostate sul server" }, { status: 503 })
      : NextResponse.json({ error: "token mancante o non valido: copialo dalla pagina Avvisi di Saldi" }, { status: 401 });
  }
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "JSON non valido" }, { status: 400 });
  }
  const parsed = parseAmount(body.importo ?? body.amount);
  if (!parsed) return NextResponse.json({ error: "importo mancante o non leggibile" }, { status: 400 });
  const merchant = text(body.esercente ?? body.merchant, 80) || "Pagamento";
  try {
    await notifyLivePayment({ ...parsed, merchant, card: text(body.carta ?? body.card, 60) || undefined, place: text(body.luogo ?? body.place, 80) || undefined });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 503 });
  }
}
