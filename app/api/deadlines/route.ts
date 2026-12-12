import { NextResponse, type NextRequest } from "next/server";
import { getDeadline, removeDeadline, saveDeadline } from "@/lib/deadline-store";
import { afterDone, DOCUMENT_REMIND_DAYS, DOCUMENTS, MAX_REMIND_DAYS, type Repeat } from "@/lib/deadlines";
import { parseNumber } from "@/lib/parse";
import { todayRome } from "@/lib/history";
import { isCategory } from "@/lib/categories";
import { listCustomCategories } from "@/lib/cat-store";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const REPEATS: Repeat[] = ["none", "monthly", "yearly"];

function back(request: NextRequest, params: Record<string, string> = {}) {
  const url = new URL("/scadenze", request.url);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  return NextResponse.redirect(url, 303);
}

/** Scadenze manuali: aggiungi, modifica, segna come fatta (passa alla prossima), elimina. */
export async function POST(request: NextRequest) {
  const form = await request.formData();
  const action = String(form.get("action") ?? "save");
  const id = String(form.get("id") ?? "").trim();

  if (action === "delete") {
    if (id) await removeDeadline(id);
    return back(request);
  }
  if (action === "done") {
    const d = id ? await getDeadline(id) : null;
    if (!d) return back(request, { error: "Scadenza non trovata" });
    const next = afterDone(d, todayRome());
    if (next) await saveDeadline({ ...d, date: next, updatedAt: new Date().toISOString() });
    else await removeDeadline(id);
    return back(request);
  }

  // Prova gratuita: "Disdici <servizio>", senza ripetizione, avviso 2 giorni prima del rinnovo
  const trial = form.get("trial") === "1";
  // Documento: nome e durata dal tipo scelto, si ripete ogni N anni, promemoria 90 giorni prima (rinnovo e appuntamenti)
  const doc = DOCUMENTS.find((x) => x.key === String(form.get("doc") ?? ""));
  if (form.has("doc") && !doc) return back(request, { error: "Documento non valido" });
  const raw = String(form.get("name") ?? "").trim() || (doc?.name ?? "");
  const name = (trial && raw && !/^disdici\b/i.test(raw) ? `Disdici ${raw}` : raw).slice(0, 80);
  const date = String(form.get("date") ?? "").trim();
  const amount = parseNumber(form.get("amount"));
  const repeat = (doc ? "yearly" : String(form.get("repeat") ?? "none")) as Repeat;
  const defRemind = trial ? "2" : doc ? String(DOCUMENT_REMIND_DAYS) : "7";
  const remindDays = Number(String(form.get("remindDays") ?? defRemind).trim() || defRemind);
  const years = Number(String(form.get("years") ?? doc?.years ?? "1").trim() || "1");
  const note = String(form.get("note") ?? "").trim().slice(0, 200) || (trial ? "Prova gratuita: se non ti serve, disdici prima del rinnovo." : null);

  await listCustomCategories().catch(() => null);
  const rawCat = String(form.get("category") ?? "").trim();
  if (rawCat && !isCategory(rawCat)) return back(request, { error: "Categoria non valida" });
  const category = rawCat && isCategory(rawCat) ? rawCat : null;
  if (category && (amount === null || amount <= 0)) return back(request, { error: "Una spesa programmata ha bisogno dell’importo" });
  if (!name) return back(request, { error: trial ? "Scrivi il servizio, es. Disney+" : "Scrivi cosa scade" });
  if (!DATE_RE.test(date) || Number.isNaN(Date.parse(date))) return back(request, { error: "Data non valida" });
  if (Number.isNaN(amount) || (amount !== null && amount < 0)) return back(request, { error: "Importo non valido" });
  if (!REPEATS.includes(repeat)) return back(request, { error: "Ripetizione non valida" });
  if (!Number.isInteger(remindDays) || remindDays < 0 || remindDays > MAX_REMIND_DAYS) return back(request, { error: `Preavviso tra 0 e ${MAX_REMIND_DAYS} giorni` });
  if (!Number.isInteger(years) || years < 1 || years > 20) return back(request, { error: "Anni tra 1 e 20" });

  const existing = id ? await getDeadline(id) : null;
  await saveDeadline({
    id: existing?.id ?? crypto.randomUUID(),
    name,
    date,
    amount,
    repeat,
    remindDays,
    note,
    updatedAt: new Date().toISOString(),
    ...(repeat === "yearly" && years > 1 ? { years } : {}),
    ...(category ? { category } : {}),
  });
  return back(request);
}
