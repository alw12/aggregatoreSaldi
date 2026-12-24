import { NextResponse, type NextRequest } from "next/server";
import { AUTH_COOKIE, authRole } from "@/lib/auth";
import { bearerMatches } from "@/lib/token";

// /api/portfolio/sync si autentica da sé con SYNC_TOKEN, /api/cron/daily e /api/cron/spese con CRON_SECRET,
// /api/spese/live con il token mostrato nella pagina Avvisi (automazione del telefono), /api/telegram/webhook
// con il segreto che Telegram rimanda nell'header X-Telegram-Bot-Api-Secret-Token.
// /api/passkey/login verifica da sé la firma della passkey.
// Il connettore di Claude: /api/mcp vuole un token OAuth, registrazione/token/revoca sono il protocollo
// OAuth stesso, /.well-known sono metadati pubblici. Il consenso (/oauth/authorize) resta dietro il login.
const PUBLIC_PATHS = [
  "/login",
  "/api/login",
  "/api/passkey/login",
  "/api/portfolio/sync",
  "/api/cron/daily",
  "/api/cron/spese",
  "/api/spese/live",
  "/api/telegram/webhook",
  "/api/mcp",
  "/api/oauth/register",
  "/api/oauth/token",
  "/api/oauth/revoke",
];

/**
 * Il bot è di sola lettura: niente POST (API, form, server action) e niente collegamento banche,
 * il cui callback salva la sessione anche se arriva in GET. Può solo fare logout.
 */
export function botAllowed(method: string, pathname: string): boolean {
  if (pathname === "/api/logout") return true;
  // Il backup contiene anche sessioni bancarie e iscrizioni push: solo per il proprietario
  if (pathname.startsWith("/api/eb/") || pathname === "/api/backup") return false;
  return method === "GET" || method === "HEAD";
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (PUBLIC_PATHS.includes(pathname) || pathname.startsWith("/.well-known/")) return NextResponse.next();

  // Il calendario delle scadenze: Google e Apple non sanno fare il login, l'indirizzo casuale è la chiave
  // (la controlla la rotta). Solo lettura.
  if (/^\/api\/calendar\/[\w-]+(\.ics)?$/.test(pathname) && (request.method === "GET" || request.method === "HEAD")) return NextResponse.next();

  // Backup automatico (scripts/backup-locale.ps1): solo download, con il suo token BACKUP_TOKEN
  if (
    pathname === "/api/backup" &&
    request.method === "GET" &&
    (await bearerMatches(request.headers.get("authorization"), process.env.BACKUP_TOKEN))
  )
    return NextResponse.next();

  const role = await authRole(request.cookies.get(AUTH_COOKIE)?.value);
  if (role === "owner") return NextResponse.next();
  if (role === "bot") {
    return botAllowed(request.method, pathname)
      ? NextResponse.next()
      : NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const url = new URL("/login", request.url);
  // Con la query: il consenso OAuth deve ritrovare i suoi parametri dopo il login
  if (pathname !== "/") url.searchParams.set("next", pathname + request.nextUrl.search);
  return NextResponse.redirect(url);
}

export const config = {
  // Manifest, icone, service worker e schermata offline devono essere leggibili senza login (il browser li scarica senza cookie);
  // pdfjs/ sono i file pubblici di pdf.js (worker e font), uguali per tutti
  matcher: ["/((?!_next/static|_next/image|favicon.ico|robots.txt|manifest.webmanifest|sw.js|offline/|icons/|pdfjs/).*)"],
};
