import { NextResponse, type NextRequest } from "next/server";
import { getManualAccount, removeManualAccount, saveManualAccount } from "@/lib/manual";
import { saveAccountPrefs } from "@/lib/account-prefs";
import { manualKey } from "@/lib/accounts";
import { parseNumber } from "@/lib/parse";
import { getAtm, saveAtm } from "@/lib/withdrawal-store";
import { todayRome } from "@/lib/history";

function back(request: NextRequest, params: Record<string, string> = {}) {
  const url = new URL("/conti", request.url);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  return NextResponse.redirect(url, 303);
}

function validCurrency(c: string): boolean {
  if (!/^[A-Z]{3}$/.test(c)) return false;
  try {
    new Intl.NumberFormat("it-IT", { style: "currency", currency: c });
    return true;
  } catch {
    return false;
  }
}

export async function POST(request: NextRequest) {
  const form = await request.formData();
  const action = String(form.get("action") ?? "save");
  const id = String(form.get("id") ?? "").trim();

  // Il conto su cui finiscono i prelievi al bancomat; vuoto = i prelievi restano spese
  if (action === "atm") {
    const account = String(form.get("account") ?? "").trim();
    const before = await getAtm();
    const acc = account ? await getManualAccount(account) : null;
    if (account && acc?.currency !== "EUR") return back(request, { error: "Scegli un conto manuale in euro" });
    if (account !== (before?.account ?? "")) await saveAtm(account ? { account, since: before?.since ?? todayRome() } : null);
    return back(request, { ok: account ? "prelievi" : "spenti" });
  }

  if (action === "delete") {
    if (id) {
      if ((await getAtm())?.account === id) await saveAtm(null);
      await removeManualAccount(id);
      await saveAccountPrefs({ [manualKey(id)]: {} });
    }
    return back(request);
  }

  const name = String(form.get("name") ?? "").trim();
  const currency = String(form.get("currency") ?? "").trim().toUpperCase() || "EUR";
  const amount = parseNumber(form.get("amount"));

  if (!name) return back(request, { error: "Inserisci un nome per il conto" });
  if (!validCurrency(currency)) return back(request, { error: "Valuta non valida (codice a 3 lettere, es. EUR)" });
  if (amount === null || Number.isNaN(amount)) return back(request, { error: "Saldo non valido" });

  const existing = id ? await getManualAccount(id) : null;
  await saveManualAccount({
    id: existing?.id ?? crypto.randomUUID(),
    name,
    currency,
    amount,
    updatedAt: new Date().toISOString(),
    countedAt: existing && existing.amount === amount ? existing.countedAt : new Date().toISOString(),
  });
  return back(request);
}
