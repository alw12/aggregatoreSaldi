import { NextResponse, type NextRequest } from "next/server";
import { AUTH_COOKIE, authCookieOptions, createAuthToken } from "@/lib/auth";
import { authenticationOptions, verifyAuthentication } from "@/lib/passkey";

/**
 * Login con passkey, pubblico (vedi PUBLIC_PATHS in proxy.ts): { step: "options" } → sfida;
 * { step: "verify", response, next } → se la firma è di una passkey registrata, cookie del proprietario.
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as { step?: string; response?: unknown; next?: string } | null;
  try {
    if (body?.step === "options") {
      const res = NextResponse.json({});
      const options = await authenticationOptions(request, res);
      return NextResponse.json(options, { headers: res.headers });
    }
    if (body?.step === "verify" && body.response && (await verifyAuthentication(request, body.response as never))) {
      const next = String(body.next ?? "/");
      const res = NextResponse.json({ ok: true, next: next.startsWith("/") && !next.startsWith("//") ? next : "/" });
      res.cookies.set(AUTH_COOKIE, await createAuthToken("owner"), authCookieOptions);
      return res;
    }
  } catch {
    // sotto: stessa risposta di una passkey sbagliata
  }
  await new Promise((r) => setTimeout(r, 1000));
  return NextResponse.json({ error: "Passkey non riconosciuta" }, { status: 401 });
}
