import { NextResponse, type NextRequest } from "next/server";
import { reorganize } from "@/lib/kv-maintenance";

export const maxDuration = 300;

/** Sposta ogni dato nell'archivio giusto e lo cifra (solo il proprietario: il bot non fa POST). */
export async function POST(request: NextRequest) {
  const back = (params: Record<string, string>) => {
    const url = new URL("/backup", request.url);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    return NextResponse.redirect(url, 303);
  };
  const form = await request.formData();
  if (form.get("confirm") !== "on") return back({ error: "Spunta la conferma prima di riorganizzare i dati" });
  try {
    const r = await reorganize();
    return back({ reorganized: String(r.keys), removed: String(r.removed), encrypted: r.encrypted ? "1" : "0" });
  } catch (e) {
    return back({ error: e instanceof Error ? e.message.slice(0, 200) : "Riorganizzazione non riuscita" });
  }
}
