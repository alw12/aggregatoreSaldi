import { NextResponse, type NextRequest } from "next/server";
import { AUTH_COOKIE, authRole } from "@/lib/auth";
import { setWriteEnabled } from "@/lib/mcp-write-tools";

/** Dalla pagina Claude: accende o spegne le modifiche da Claude. Spente, il connettore torna di sola lettura. */
export async function POST(request: NextRequest) {
  if ((await authRole(request.cookies.get(AUTH_COOKIE)?.value)) !== "owner")
    return new NextResponse("Solo il proprietario può cambiare cosa può fare Claude.", { status: 403 });
  const form = await request.formData();
  const on = form.get("on") === "1";
  await setWriteEnabled(on);
  return NextResponse.redirect(new URL(`/claude?modifiche=${on ? "on" : "off"}`, request.url), 303);
}
