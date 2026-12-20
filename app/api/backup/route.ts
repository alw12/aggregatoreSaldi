import { NextResponse, type NextRequest } from "next/server";
import { dataKey, kv } from "@/lib/store";
import { todayRome } from "@/lib/history";
import { exportAll, parseBackup, restoreAll, sealBackup } from "@/lib/backup";

export const maxDuration = 60;

// Il bot non arriva a questo endpoint (vedi botAllowed in proxy.ts): il backup contiene sessioni bancarie e iscrizioni push.

/** Scarica tutti i dati di Saldi come JSON; con ?cifrato=1 cifrato con SALDI_DATA_KEY. */
export async function GET(request: NextRequest) {
  const r = kv();
  if (!r) return NextResponse.json({ error: "Storage non configurato" }, { status: 500 });
  const backup = await exportAll(r);
  const key = request.nextUrl.searchParams.get("cifrato") === "1" ? dataKey() : null;
  if (request.nextUrl.searchParams.get("cifrato") === "1" && !key)
    return NextResponse.json({ error: "Per il backup cifrato serve SALDI_DATA_KEY" }, { status: 400 });
  return new NextResponse(JSON.stringify(key ? sealBackup(backup, key) : backup, null, 1), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="saldi-backup-${todayRome()}${key ? "-cifrato" : ""}.json"`,
      "Cache-Control": "no-store",
    },
  });
}

/** Ripristino da un file scaricato con GET (anche cifrato): riscrive le chiavi del file, le altre restano. */
export async function POST(request: NextRequest) {
  const back = (params: Record<string, string>) => {
    const url = new URL("/backup", request.url);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    return NextResponse.redirect(url, 303);
  };
  const r = kv();
  if (!r) return back({ error: "Storage non configurato" });
  const form = await request.formData();
  if (form.get("confirm") !== "on") return back({ error: "Spunta la conferma prima di ripristinare" });
  const file = form.get("file");
  if (!(file instanceof File) || !file.size) return back({ error: "Scegli il file di backup" });
  try {
    const n = await restoreAll(r, parseBackup(await file.text(), dataKey()));
    return back({ restored: String(n) });
  } catch (e) {
    return back({ error: e instanceof Error ? e.message.slice(0, 200) : "Ripristino non riuscito" });
  }
}
