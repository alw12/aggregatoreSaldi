import { NextResponse, type NextRequest } from "next/server";
import { endTrip, startTrip, tagTripSpends } from "@/lib/trip-store";
import { loadMovements } from "@/lib/transactions";

/** Modalità viaggio: `start` (nome) da oggi, `end` oggi. Si torna a Etichette. */
export async function POST(request: NextRequest) {
  const form = await request.formData();
  const action = String(form.get("action") ?? "");
  const url = new URL("/categorie/etichette", request.url);
  try {
    if (action === "start") {
      const t = await startTrip(String(form.get("name") ?? "").slice(0, 100));
      // Le spese di oggi già lette prendono subito l'etichetta
      await tagTripSpends((await loadMovements(null)).moves).catch(() => 0);
      url.searchParams.set("t", t.name);
    } else if (action === "end") {
      const t = await endTrip();
      if (t) url.searchParams.set("t", t.name);
    } else {
      throw new Error("Azione non valida");
    }
  } catch (e) {
    url.searchParams.set("error", (e instanceof Error ? e.message : String(e)).slice(0, 160));
  }
  return NextResponse.redirect(url, 303);
}
