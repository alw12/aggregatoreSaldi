import { NextResponse, type NextRequest } from "next/server";
import { AUTH_COOKIE, authCookieOptions, checkPassword, createAuthToken } from "@/lib/auth";
import { kv } from "@/lib/store";
import { pseudonym } from "@/lib/kv-crypto";

const MAX_FAILS = 10;
const LOCK_SECONDS = 15 * 60;

export async function POST(request: NextRequest) {
  const form = await request.formData();
  const password = String(form.get("password") ?? "");
  const next = String(form.get("next") ?? "/");
  const safeNext = next.startsWith("/") && !next.startsWith("//") ? next : "/";

  const fail = (error: string) => {
    const url = new URL("/login", request.url);
    url.searchParams.set("error", error);
    if (safeNext !== "/") url.searchParams.set("next", safeNext);
    return NextResponse.redirect(url, 303);
  };

  // Su Vercel il primo indirizzo di x-forwarded-for è quello del client. Senza Redis niente limite.
  const ip = (request.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
  const r = kv();
  // L'indirizzo IP non si salva: solo un'impronta (HMAC) che basta a contare i tentativi
  const failKey = `saldi:login:fail:${pseudonym(process.env.AUTH_SECRET ?? "saldi", ip)}`;
  if (r && ((await r.get<number>(failKey)) ?? 0) >= MAX_FAILS) return fail("locked");

  const role = await checkPassword(password);
  if (!role) {
    if (r) {
      const n = await r.incr(failKey);
      if (n === 1) await r.expire(failKey, LOCK_SECONDS);
    }
    // Rallenta i tentativi a forza bruta
    await new Promise((res) => setTimeout(res, 1500));
    return fail("1");
  }

  await r?.del(failKey);
  const res = NextResponse.redirect(new URL(safeNext, request.url), 303);
  res.cookies.set(AUTH_COOKIE, await createAuthToken(role), authCookieOptions);
  return res;
}
