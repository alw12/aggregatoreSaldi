import { NextResponse, type NextRequest } from "next/server";
import { addMealUse, getMealSettings, removeMealUse, saveMealSettings } from "@/lib/extras-store";
import { MEAL_DEFAULT, validateMealSettings } from "@/lib/meal-wallet";
import { parseNumber } from "@/lib/parse";
import { todayRome } from "@/lib/history";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Buoni pasto: `settings` (quanti al mese, valore, giorno, quanti ne hai oggi), `use` (buoni usati), `unuse`. */
export async function POST(request: NextRequest) {
  const form = await request.formData();
  const action = String(form.get("action") ?? "");
  const url = new URL("/buoni-pasto", request.url);
  try {
    const today = todayRome();
    if (action === "settings") {
      const saved = await getMealSettings();
      const int = (k: string, def: number) => {
        const v = String(form.get(k) ?? "").trim();
        return v === "" ? def : Number(v);
      };
      const s = {
        perMonth: int("perMonth", saved?.perMonth ?? MEAL_DEFAULT.perMonth),
        value: parseNumber(form.get("value")) ?? saved?.value ?? MEAL_DEFAULT.value,
        day: int("day", saved?.day ?? MEAL_DEFAULT.day),
        // Il saldo scritto vale da oggi: gli accrediti e i buoni usati prima sono già dentro
        startCount: int("count", MEAL_DEFAULT.startCount),
        since: today,
      };
      const err = validateMealSettings(s);
      if (err) throw new Error(err);
      await saveMealSettings(s);
    } else if (action === "use") {
      if (!(await getMealSettings())) throw new Error("Prima scrivi quanti buoni hai");
      const count = Number(String(form.get("count") ?? "").trim());
      const date = String(form.get("date") ?? "").trim() || today;
      if (!Number.isInteger(count) || count < 1 || count > 100) throw new Error("Buoni usati: un numero intero da 1 a 100");
      if (!DATE_RE.test(date) || date > today) throw new Error("Data non valida (non nel futuro)");
      await addMealUse({ id: crypto.randomUUID(), date, count, note: String(form.get("note") ?? "").trim().slice(0, 100) || null });
    } else if (action === "unuse") {
      await removeMealUse(String(form.get("id") ?? ""));
    } else {
      throw new Error("Azione non valida");
    }
    url.searchParams.set("ok", "1");
  } catch (e) {
    url.searchParams.set("error", (e instanceof Error ? e.message : String(e)).slice(0, 160));
  }
  return NextResponse.redirect(url, 303);
}
