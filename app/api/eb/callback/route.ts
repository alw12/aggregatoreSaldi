import { after, NextResponse, type NextRequest } from "next/server";
import { authorizeSession } from "@/lib/eb";
import { STATE_COOKIE, saveSession, type StoredAccount } from "@/lib/store";
import { loadMovements, resetHistoryRead } from "@/lib/transactions";
import { psuHeadersFrom } from "@/lib/data";

// Dopo il collegamento si scarica lo storico lungo (fino a 12 mesi, molte pagine): serve più tempo del normale
export const maxDuration = 60;

function back(request: NextRequest, params: Record<string, string>) {
  const url = new URL("/connect", request.url);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const res = NextResponse.redirect(url, 303);
  res.cookies.delete({ name: STATE_COOKIE, path: "/api/eb/callback" });
  return res;
}

export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams;
  const error = q.get("error");
  if (error) return back(request, { error: q.get("error_description") ?? error });

  const code = q.get("code");
  const state = q.get("state");
  const expected = request.cookies.get(STATE_COOKIE)?.value;
  if (!code) return back(request, { error: "Codice di autorizzazione mancante" });
  if (!state || state !== expected) return back(request, { error: "State non valido: riprova il collegamento" });

  try {
    const session = await authorizeSession(code);
    const accounts: StoredAccount[] = session.accounts
      .filter((a): a is typeof a & { uid: string } => Boolean(a.uid))
      .map((a) => ({
        uid: a.uid,
        iban: a.account_id?.iban,
        label: a.details || a.product || a.name || a.account_id?.iban || "Conto",
        currency: a.currency,
        type: a.cash_account_type,
      }));

    await saveSession({
      sessionId: session.session_id,
      aspsp: session.aspsp,
      validUntil: session.access.valid_until,
      createdAt: new Date().toISOString(),
      accounts,
    });

    // SCA appena fatta: è il momento in cui la banca concede più storico. Si chiede subito, dopo la risposta
    const psu = psuHeadersFrom(request.headers);
    after(async () => {
      await resetHistoryRead(accounts.map((a) => a.uid)).catch(() => undefined);
      await loadMovements(psu).catch(() => undefined);
    });

    const res = NextResponse.redirect(new URL("/", request.url), 303);
    res.cookies.delete({ name: STATE_COOKIE, path: "/api/eb/callback" });
    return res;
  } catch (e) {
    return back(request, { error: (e instanceof Error ? e.message : String(e)).slice(0, 300) });
  }
}
