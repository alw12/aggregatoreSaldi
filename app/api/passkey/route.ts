import { NextResponse, type NextRequest } from "next/server";
import { AUTH_COOKIE, authRole } from "@/lib/auth";
import { registrationOptions, removePasskey, verifyRegistration } from "@/lib/passkey";

/**
 * Gestione delle passkey, solo per il proprietario (il proxy chiede già il login; qui si esclude anche il bot).
 * JSON { step: "options" } → opzioni per il browser; { step: "verify", response, name } → salva la passkey.
 * Form action=delete&id=… → la toglie.
 */
export async function POST(request: NextRequest) {
  if ((await authRole(request.cookies.get(AUTH_COOKIE)?.value)) !== "owner") {
    return NextResponse.json({ error: "Solo il proprietario gestisce le passkey" }, { status: 403 });
  }
  if (!request.headers.get("content-type")?.includes("application/json")) {
    const form = await request.formData();
    const id = String(form.get("id") ?? "");
    if (form.get("action") === "delete" && id) await removePasskey(id);
    return NextResponse.redirect(new URL("/accesso", request.url), 303);
  }
  const body = (await request.json().catch(() => null)) as { step?: string; response?: unknown; name?: string } | null;
  try {
    if (body?.step === "options") {
      const res = NextResponse.json({});
      const options = await registrationOptions(request, res);
      return NextResponse.json(options, { headers: res.headers });
    }
    if (body?.step === "verify" && body.response) {
      const pk = await verifyRegistration(request, body.response as never, String(body.name ?? ""));
      return NextResponse.json({ ok: true, name: pk.name });
    }
    return NextResponse.json({ error: "Richiesta non valida" }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message.slice(0, 200) : "Errore" }, { status: 400 });
  }
}
