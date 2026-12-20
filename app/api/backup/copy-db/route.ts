import { NextResponse, type NextRequest } from "next/server";
import { copyFromPrevious } from "@/lib/kv-maintenance";

export const maxDuration = 300;

/** Copia i dati dal database di prima a quello nuovo (solo il proprietario: il bot non fa POST). */
export async function POST(request: NextRequest) {
  const back = (params: Record<string, string>) => {
    const url = new URL("/backup", request.url);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    return NextResponse.redirect(url, 303);
  };
  const form = await request.formData();
  if (form.get("confirm") !== "on") return back({ error: "Spunta la conferma prima di copiare i dati" });
  try {
    const r = await copyFromPrevious();
    return back({ copied: String(r.keys) });
  } catch (e) {
    return back({ error: e instanceof Error ? e.message.slice(0, 200) : "Copia non riuscita" });
  }
}
