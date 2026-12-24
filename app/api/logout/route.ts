import { NextResponse, type NextRequest } from "next/server";
import { AUTH_COOKIE } from "@/lib/auth";

export async function POST(request: NextRequest) {
  // out=1: chi è appena uscito non si ritrova subito la richiesta di Face ID
  const res = NextResponse.redirect(new URL("/login?out=1", request.url), 303);
  res.cookies.delete(AUTH_COOKIE);
  return res;
}
