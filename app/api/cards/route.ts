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

function back(request: NextRequest, params: Record<string, string> = {}) {
  const url = new URL("/carte", request.url);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  return NextResponse.redirect(url, 303);
}

export async function POST(request: NextRequest) {
  const form = await request.formData();
  const action = String(form.get("action") ?? "save");
  const id = String(form.get("id") ?? "").trim();

  // Nome di una carta vista nei movimenti (solo le ultime 4 cifre, mai il numero intero)
  if (action === "label") {
    const last4 = String(form.get("last4") ?? "").trim();
    const label = String(form.get("label") ?? "").replace(/\s+/g, " ").trim().slice(0, 40);
    const url = new URL("/spese-carte", request.url);
    if (!/^\d{4}$/.test(last4)) url.searchParams.set("error", "Carta non riconosciuta");
    else {
      await setCardName(last4, label);
      // Togliere una carta aggiunta da te toglie anche il conto collegato
      if (!label) await setCardAccount(last4, "");
    }
    url.hash = last4 && label ? `carta-${last4}` : "";
    return NextResponse.redirect(url, 303);
  }

  // Il conto da cui paga una carta, quando la banca non ne scrive le cifre (es. Revolut)
  if (action === "account") {
    const last4 = String(form.get("last4") ?? "").trim();
    const account = accountOf(form);
    const url = new URL("/spese-carte", request.url);
    const other = /^\d{4}$/.test(last4) ? await accountTaken(account, last4) : null;
    if (!/^\d{4}$/.test(last4)) url.searchParams.set("error", "Carta non riconosciuta");
    else if (other) url.searchParams.set("error", `I pagamenti di quel conto vanno già alla carta •••• ${other}: scollegala prima`);
    else await setCardAccount(last4, account);
    url.hash = `carta-${last4}`;
    return NextResponse.redirect(url, 303);
  }

  // Carta nuova da Spese per carta: di debito si ricorda solo il nome, di credito diventa una carta di credito a mano
  if (action === "add") {
    const url = new URL("/spese-carte", request.url);
    const fail = (msg: string) => {
      url.searchParams.set("error", msg);
      url.hash = "modulo";
      return NextResponse.redirect(url, 303);
    };
    const name = String(form.get("name") ?? "").replace(/\s+/g, " ").trim().slice(0, 40);
    const last4 = String(form.get("last4") ?? "").replace(/\s/g, "");
    if (!name) return fail("Inserisci un nome per la carta");
    if (!/^\d{4}$/.test(last4)) return fail("Inserisci le ultime 4 cifre della carta");
    if (form.get("kind") === "credit") {
      if ((await listCards()).some((c) => c.last4 === last4)) return fail(`Una carta di credito •••• ${last4} c’è già`);
      await saveCard({ id: crypto.randomUUID(), name, last4, balance: 0, limit: null, chargeDay: null, updatedAt: new Date().toISOString() });
      url.hash = "carte-credito";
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

  const name = String(form.get("name") ?? "").trim();
  const last4Raw = String(form.get("last4") ?? "").replace(/\s/g, "");
  const balance = parseNumber(form.get("balance"));
  const limit = parseNumber(form.get("limit"));
  const chargeDay = parseNumber(form.get("chargeDay"));

  if (!name) return back(request, { error: "Inserisci un nome per la carta" });
  // Solo le ultime 4 cifre: un numero completo non deve mai finire nello storage
  if (last4Raw && !/^\d{4}$/.test(last4Raw)) return back(request, { error: "Inserisci solo le ultime 4 cifre della carta" });
  if (balance === null || Number.isNaN(balance) || balance < 0) return back(request, { error: "Importo speso non valido" });
  if (Number.isNaN(limit) || (limit !== null && limit <= 0)) return back(request, { error: "Plafond non valido" });
  if (Number.isNaN(chargeDay) || (chargeDay !== null && (!Number.isInteger(chargeDay) || chargeDay < 1 || chargeDay > 31)))
    return back(request, { error: "Giorno di addebito non valido (1–31)" });

  const existing = id ? await getCard(id) : null;
  await saveCard({
    id: existing?.id ?? crypto.randomUUID(),
    name,
    last4: last4Raw || null,
    balance,
    limit,
    chargeDay,
    updatedAt: new Date().toISOString(),
  });
  return back(request);
}
