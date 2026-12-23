import { NextResponse, type NextRequest } from "next/server";
import { listAccountPrefs, saveAccountPrefs } from "@/lib/account-prefs";
import { accountHref, accountIdOf, manualKey, moveAccount, orderBanks, orderManual, prefKey } from "@/lib/accounts";
import { loadDashboard } from "@/lib/data";
import { listManualAccounts } from "@/lib/manual";
import { parseNumber } from "@/lib/parse";

/** Preferenze di un conto: nome, soglia e "nascosto" (dalla sua scheda), posto nell'elenco (da Conti). */
export async function POST(request: NextRequest) {
  const form = await request.formData();
  const id = accountIdOf(String(form.get("id") ?? "").trim());
  const action = String(form.get("action") ?? "save");
  const go = (path: string, params: Record<string, string> = {}) => {
    const url = new URL(path, request.url);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    return NextResponse.redirect(url, 303);
  };

  // Solo l'ultima lettura salvata: per le preferenze non serve chiamare la banca
  const [banks, manual, prefs] = await Promise.all([loadDashboard({}, { cacheOnly: true }), listManualAccounts(), listAccountPrefs()]);
  const bankAccount = banks.flatMap((b) => b.accounts).find((a) => a.uid === id);
  const key = bankAccount ? prefKey(bankAccount) : manual.some((a) => manualKey(a.id) === id) ? id : null;
  if (!key) return go("/conti", { error: "Conto non trovato" });

  if (action === "up" || action === "down") {
    const dir = action === "up" ? -1 : 1;
    // I conti manuali hanno il loro riquadro in fondo: si ordinano fra loro
    const groups = bankAccount ? orderBanks(banks).map((b) => b.accounts.map(prefKey)) : orderManual(manual, prefs).map((a) => [manualKey(a.id)]);
    const keys = moveAccount(groups, key, dir).flat();
    await saveAccountPrefs(Object.fromEntries(keys.map((k, position) => [k, { ...prefs[k], position }])));
    return go("/conti#ordine");
  }

  if (action === "show") {
    await saveAccountPrefs({ [key]: { ...prefs[key], hidden: false } });
    return go("/conti#ordine");
  }

  const threshold = parseNumber(form.get("threshold"));
  if (Number.isNaN(threshold) || (threshold !== null && threshold < 0)) return go(accountHref(id), { error: "Soglia non valida" });
  await saveAccountPrefs({
    [key]: {
      ...prefs[key],
      nick: bankAccount ? String(form.get("nick") ?? "") : undefined,
      hidden: form.get("hidden") === "1",
      threshold: threshold === null ? undefined : Math.round(threshold * 100) / 100,
    },
  });
  return go(accountHref(id), { ok: "1" });
}
