import { NextResponse, type NextRequest } from "next/server";
import { bearerMatches } from "@/lib/token";
import { loadMovements } from "@/lib/transactions";
import { lastSpendRun } from "@/lib/spend-alerts";
import { sendWeeklyCoach } from "@/lib/coach-send";
import { loadOverview } from "@/lib/overview";

export const maxDuration = 60;

/**
 * Controllo frequente delle spese (es. ogni ora da GitHub Actions, vedi .github/workflows/spese.yml):
 * rilegge i movimenti dalla banca quando la cache di 6 ore è scaduta e manda su Telegram quelli nuovi.
 * Senza header PSU la banca conta la lettura nel limite di 4 al giorno: la cache fa sì che restino 4.
 */
export async function GET(request: NextRequest) {
  if (!(await bearerMatches(request.headers.get("authorization"), process.env.CRON_SECRET))) {
    await new Promise((r) => setTimeout(r, 1500));
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  try {
    const { fetchedAt, errors } = await loadMovements({});
    // Il lunedì mattina, al primo controllo dopo le 8: il messaggio dell'assistente del budget
    const coach = await sendWeeklyCoach(() => loadOverview({}, { cacheOnly: true })).catch(() => false);
    return NextResponse.json({ fetchedAt, errors, last: await lastSpendRun(), coach });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message.slice(0, 300) : String(e) }, { status: 500 });
  }
}
