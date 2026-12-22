import { NextResponse, type NextRequest } from "next/server";
import { getCard, listCards, removeCard, saveCard } from "@/lib/cards";
import { parseNumber } from "@/lib/parse";
import { listCardAccounts, setCardAccount, setCardName } from "@/lib/card-names";

/** Un conto paga con una carta sola: se un'altra carta usa già quel conto, il suo numero. */
async function accountTaken(account: string, last4: string): Promise<string | null> {
  if (!account) return null;
  const linked = await listCardAccounts();
  return Object.entries(linked).find(([l4, a]) => a === account && l4 !== last4)?.[0] ?? null;
}

const accountOf = (form: FormData) => String(form.get("account") ?? "").replace(/\s+/g, " ").trim().slice(0, 120);

function back(request: NextRequest, params: Record<string, string> = {}, path = "/carte") {
  const url = new URL(path, request.url);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  return NextResponse.redirect(url, 303);
}

/** Speso (null = campo vuoto), plafond e giorno di addebito di una carta di credito, controllati. */
function creditFields(form: FormData): { error: string } | { balance: number | null; limit: number | null; chargeDay: number | null } {
  const balance = parseNumber(form.get("balance"));
  const limit = parseNumber(form.get("limit"));
  const chargeDay = parseNumber(form.get("chargeDay"));
  if (Number.isNaN(balance) || (balance !== null && balance < 0)) return { error: "Importo speso non valido" };
  if (Number.isNaN(limit) || (limit !== null && limit <= 0)) return { error: "Plafond non valido" };
  if (Number.isNaN(chargeDay) || (chargeDay !== null && (!Number.isInteger(chargeDay) || chargeDay < 1 || chargeDay > 31))) return { error: "Giorno di addebito non valido (1–31)" };
  return { balance, limit, chargeDay };
}

export async function POST(request: NextRequest) {
  const form = await request.formData();
  const action = String(form.get("action") ?? "save");
  const id = String(form.get("id") ?? "").trim();

  // Nome di una carta vista nei movimenti (solo le ultime 4 cifre, mai il numero intero)
  if (action === "label") {
    const last4 = String(form.get("last4") ?? "").trim();
    const label = String(form.get("label") ?? "").replace(/\s+/g, " ").trim().slice(0, 40);
    // Con un nome si resta sulla carta; senza, può non esserci più (aggiunta da te e mai vista): si torna all'elenco
    const url = new URL(/^\d{4}$/.test(last4) && label ? `/carte/${last4}` : "/carte", request.url);
    if (!/^\d{4}$/.test(last4)) url.searchParams.set("error", "Carta non riconosciuta");
    else {
      await setCardName(last4, label);
      // Togliere una carta aggiunta da te toglie anche il conto collegato
      if (!label) await setCardAccount(last4, "");
    }
    return NextResponse.redirect(url, 303);
  }

  // Il conto da cui paga una carta, quando la banca non ne scrive le cifre (es. Revolut)
  if (action === "account") {
    const last4 = String(form.get("last4") ?? "").trim();
    const account = accountOf(form);
    const url = new URL(/^\d{4}$/.test(last4) ? `/carte/${last4}` : "/carte", request.url);
    const other = /^\d{4}$/.test(last4) ? await accountTaken(account, last4) : null;
    if (!/^\d{4}$/.test(last4)) url.searchParams.set("error", "Carta non riconosciuta");
    else if (other) url.searchParams.set("error", `I pagamenti di quel conto vanno già alla carta •••• ${other}: scollegala prima`);
    else await setCardAccount(last4, account);
    return NextResponse.redirect(url, 303);
  }

  // Carta nuova: di debito si ricorda solo il nome, di credito diventa una carta di credito a mano
  if (action === "add") {
    const url = new URL("/carte", request.url);
    const fail = (msg: string) => {
      url.searchParams.set("error", msg);
      url.hash = "modulo";
      return NextResponse.redirect(url, 303);
    };
    const name = String(form.get("name") ?? "").replace(/\s+/g, " ").trim().slice(0, 40);
    const last4 = String(form.get("last4") ?? "").replace(/\s/g, "");
    if (!name) return fail("Inserisci un nome per la carta");
    const isCredit = form.get("kind") === "credit";
    // Per una carta di credito le cifre sono facoltative: lo speso lo scrivi tu
    if (!/^\d{4}$/.test(last4) && !(isCredit && !last4)) return fail("Inserisci le ultime 4 cifre della carta");
    if (isCredit) {
      if (last4 && (await listCards()).some((c) => c.last4 === last4)) return fail(`Una carta di credito •••• ${last4} c’è già`);
      const f = creditFields(form);
      if ("error" in f) return fail(f.error);
      const id = crypto.randomUUID();
      await saveCard({ id, name, last4: last4 || null, balance: f.balance ?? 0, limit: f.limit, chargeDay: f.chargeDay, updatedAt: new Date().toISOString() });
      url.hash = `carta-${last4 || id}`;
    } else {
      const account = accountOf(form);
      const other = await accountTaken(account, last4);
      if (other) return fail(`I pagamenti di quel conto vanno già alla carta •••• ${other}`);
      await setCardName(last4, name);
      await setCardAccount(last4, account);
      url.hash = `carta-${last4}`;
    }
    return NextResponse.redirect(url, 303);
  }

  if (action === "delete") {
    if (id) await removeCard(id);
    return back(request);
  }

  // Lo speso aggiornato dal dettaglio di una carta: si torna lì
  const detail = id && form.get("detail") === "1" ? `/carte/${encodeURIComponent(id)}` : "/carte";
  const name = String(form.get("name") ?? "").trim();
  const last4Raw = String(form.get("last4") ?? "").replace(/\s/g, "");
  if (!name) return back(request, { error: "Inserisci un nome per la carta" });
  // Solo le ultime 4 cifre: un numero completo non deve mai finire nello storage
  if (last4Raw && !/^\d{4}$/.test(last4Raw)) return back(request, { error: "Inserisci solo le ultime 4 cifre della carta" });
  const f = creditFields(form);
  if ("error" in f) return back(request, { error: f.error }, detail);
  if (f.balance === null) return back(request, { error: "Importo speso non valido" }, detail);

  const existing = id ? await getCard(id) : null;
  await saveCard({
    id: existing?.id ?? crypto.randomUUID(),
    name,
    last4: last4Raw || null,
    balance: f.balance,
    limit: f.limit,
    chargeDay: f.chargeDay,
    updatedAt: new Date().toISOString(),
  });
  return back(request, {}, detail);
}
