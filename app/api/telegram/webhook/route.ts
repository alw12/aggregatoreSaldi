import { NextResponse, type NextRequest } from "next/server";
import { checkBearer } from "@/lib/token";
import { webhookSecret } from "@/lib/telegram";
import { handleUpdate, type TgUpdate } from "@/lib/telegram-bot";

export const maxDuration = 60;

/**
 * Webhook del bot Telegram (attivato da Avvisi ▸ Attiva i comandi). Telegram manda in ogni chiamata
 * l'header X-Telegram-Bot-Api-Secret-Token con il segreto scelto da Saldi; senza quello non si risponde.
 */
export async function POST(request: NextRequest) {
  const secret = request.headers.get("x-telegram-bot-api-secret-token");
  if ((await checkBearer(secret ? `Bearer ${secret}` : null, (await webhookSecret()) ?? undefined)) !== "ok") {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  let update: TgUpdate;
  try {
    update = await request.json();
  } catch {
    return NextResponse.json({ ok: true });
  }
  // Sempre 200: con un errore Telegram rimanderebbe lo stesso messaggio più volte
  await handleUpdate(update).catch(() => undefined);
  return NextResponse.json({ ok: true });
}
