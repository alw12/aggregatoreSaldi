import { NextResponse, type NextRequest } from "next/server";
import { cleanWeights, DEFAULT_WEIGHTS, type HealthKey } from "@/lib/health";
import { saveWeights } from "@/lib/health-store";

/** Pesi del voto della salute finanziaria (o `reset` per tornare ai predefiniti); poi si torna ad Andamento. */
export async function POST(request: NextRequest) {
  const form = await request.formData();
  const url = new URL("/andamento", request.url);
  try {
    if (form.get("reset") === "1") {
      await saveWeights({ ...DEFAULT_WEIGHTS });
    } else {
      const raw: Record<string, number> = {};
      for (const k of Object.keys(DEFAULT_WEIGHTS) as HealthKey[]) {
        const v = Number(String(form.get(k) ?? "").replace(",", "."));
        if (!Number.isFinite(v) || v < 0 || v > 100) throw new Error(`Peso non valido per “${k}”: un numero da 0 a 100`);
        raw[k] = Math.round(v);
      }
      if (Object.values(raw).every((v) => v === 0)) throw new Error("Almeno una componente deve pesare più di 0");
      await saveWeights(cleanWeights(raw));
    }
    url.searchParams.set("ok", "1");
  } catch (e) {
    url.searchParams.set("error", (e instanceof Error ? e.message : String(e)).slice(0, 160));
  }
  return NextResponse.redirect(url, 303);
}
