import { NextResponse, type NextRequest } from "next/server";
import { AUTH_COOKIE, authRole } from "@/lib/auth";
import { confirmLink, sendTelegram, setupBot, startLink, unlinkTelegram } from "@/lib/telegram";
import { requestOrigin } from "@/lib/origin";

/** Collegamento del bot Telegram dalla pagina Avvisi: solo il proprietario. */
export async function POST(request: NextRequest) {
  if ((await authRole(request.cookies.get(AUTH_COOKIE)?.value)) !== "owner") {
    return NextResponse.json({ error: "solo il proprietario può collegare Telegram" }, { status: 403 });
  }
  let body: { action?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "JSON non valido" }, { status: 400 });
  }
  try {
    switch (body.action) {
      case "link":
        return NextResponse.json(await startLink());
      case "confirm": {
        const res = await confirmLink();
        // Appena collegata la chat si attivano anche i comandi (in locale, senza https, non si può)
        const commands = res.linked ? await setupBot(requestOrigin(request.headers)).then(() => true, () => false) : false;
        return NextResponse.json({ ...res, commands });
      }
      case "commands":
        await setupBot(requestOrigin(request.headers));
        await sendTelegram("✅ Comandi attivi: tocca ☰ accanto al campo di testo, oppure scrivi /menu.", [[{ text: "☰ Menu", data: "c:menu" }]]);
        return NextResponse.json({ ok: true });
      case "test":
        return NextResponse.json({ ok: await sendTelegram("👋 Prova da <b>Saldi</b>: gli avvisi sulle spese arrivano qui.") });
      case "unlink":
        await unlinkTelegram();
        return NextResponse.json({ ok: true });
      default:
        return NextResponse.json({ error: "azione non valida" }, { status: 400 });
    }
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}
