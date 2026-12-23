import { NextResponse, type NextRequest } from "next/server";
import { readStatement } from "@/lib/import-moves";
import { MAX_FILE, parseTable } from "@/lib/table-file";
import { confirmDraft, removeDraft, removeImport, saveDraft } from "@/lib/import-store";
import { listSessions } from "@/lib/store";
import { listManualAccounts } from "@/lib/manual";

/**
 * Estratto conto da un file: `upload` lo legge e lo mostra senza salvare niente, `confirm` lo salva,
 * `discard` lo butta, `undo` toglie un'importazione intera.
 */
export async function POST(request: NextRequest) {
  const url = new URL("/importa", request.url);
  const go = (params: Record<string, string>) => {
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    return NextResponse.redirect(url, 303);
  };
  try {
    const form = await request.formData();
    const id = String(form.get("id") ?? "");
    switch (form.get("action")) {
      case "upload": {
        const file = form.get("file");
        if (!(file instanceof File) || !file.size) return go({ error: "Scegli il file scaricato dalla banca" });
        if (file.size > MAX_FILE) return go({ error: "Il file supera i 4 MB: scarica un periodo più corto" });
        const account = String(form.get("account") ?? "");
        const [sessions, manual] = await Promise.all([listSessions(), listManualAccounts()]);
        const known = [...sessions.flatMap((s) => s.accounts.map((a) => `${s.aspsp.name}, ${a.label}`)), ...manual.map((a) => a.name)];
        if (!known.includes(account)) return go({ error: "Scegli il conto del file" });
        const statement = readStatement(parseTable(new Uint8Array(await file.arrayBuffer())));
        if (!statement.rows.length) return go({ error: "Nel file non ci sono movimenti con data e importo" });
        return go({ bozza: await saveDraft({ file: file.name.slice(0, 80), account, statement }) });
      }
      case "confirm":
      case "flip":
        return go({ ok: (await confirmDraft(id, form.get("action") === "flip")).id });
      case "discard":
        await removeDraft(id);
        return go({});
      case "undo":
        await removeImport(id);
        return go({ ok: "tolto" });
    }
    return go({ error: "Azione non valida" });
  } catch (e) {
    return go({ error: (e instanceof Error ? e.message : "File non leggibile").slice(0, 200) });
  }
}
