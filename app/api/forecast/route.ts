import { NextResponse, type NextRequest } from "next/server";
import { saveForecastSettings } from "@/lib/forecast-store";
import { parseNumber } from "@/lib/parse";

/** Conto da seguire nella previsione (vuoto = tutta la liquidità) e soglia sotto cui avvisare (vuoto = mai). */
export async function POST(request: NextRequest) {
  const form = await request.formData();
  const url = new URL("/previsione", request.url);
  const threshold = parseNumber(form.get("threshold"));
  if (Number.isNaN(threshold) || (threshold !== null && threshold < 0)) {
    url.searchParams.set("error", "Soglia non valida");
    return NextResponse.redirect(url, 303);
  }
  const account = String(form.get("account") ?? "").slice(0, 120) || null;
  await saveForecastSettings({ account, threshold: threshold === null ? null : Math.round(threshold * 100) / 100 });
  url.searchParams.set("ok", "1");
  return NextResponse.redirect(url, 303);
}
