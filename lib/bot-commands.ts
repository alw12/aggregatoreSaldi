/** Comandi e pulsanti del bot Telegram condivisi tra risposte e avvisi sulle spese (logica pura). */

import type { Movement } from "./flows";
import { CATEGORIES, categorize, type CatOpts } from "./categories";

export type Button = { text: string; data?: string; url?: string };

/** Comandi del menu di Telegram (nome senza "/", descrizione). */
export const COMMANDS: [string, string][] = [
  ["menu", "Tutti i pulsanti"],
  ["saldi", "Patrimonio e saldo di ogni conto"],
  ["oggi", "Spese di oggi"],
  ["settimana", "Spese degli ultimi 7 giorni"],
  ["mese", "Il mese: entrate, uscite e previsione"],
  ["categorie", "Spese del mese per categoria"],
  ["movimenti", "Ultimi movimenti, da toccare per i dettagli"],
  ["budget", "Tetti di spesa e obiettivo"],
  ["assistente", "Quanto puoi spendere e cosa sistemare"],
  ["posso", "Posso permettermelo? /posso 300 scarpe"],
  ["viaggio", "Modalità viaggio: /viaggio Lisbona 2026"],
  ["daricevere", "Chi ti deve dei soldi"],
  ["anno", "Il tuo anno in numeri"],
  ["ricorrenti", "Abbonamenti e spese fisse"],
  ["investimenti", "ETF, crypto e buoni"],
  ["debiti", "Debiti e carte di credito"],
  ["avvisi", "Cose da sistemare"],
  ["cerca", "Cerca una controparte: /cerca esselunga"],
  ["aiuto", "Come funziona"],
];

export const BACK: Button[] = [{ text: "Menu", data: "c:menu" }];

/** Chiave corta e stabile di un movimento per i pulsanti (Telegram accetta al massimo 64 byte). */
export function moveKey(id: string): string {
  let h1 = 0xdeadbeef ^ id.length;
  let h2 = 0x41c6ce57 ^ id.length;
  for (let i = 0; i < id.length; i++) {
    const c = id.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

/** Pulsanti sotto l'avviso di una spesa: dettagli, etichetta, categoria, "anticipata per" e, per un abbonamento nuovo, il promemoria per disdirlo. */
export function spendButtons(m: Movement, cat: CatOpts, opts: { trial?: boolean } = {}): Button[][] {
  const key = categorize(m, cat);
  const k = moveKey(m.id);
  const rows: Button[][] = [
    [{ text: "Dettagli", data: `mv:${k}` }, { text: "Etichetta", data: `tm:${k}` }],
    [{ text: CATEGORIES[key].label, data: `cm:${k}` }, { text: "Anticipata", data: `ca:${k}` }],
  ];
  if (opts.trial) rows.push([{ text: "Ricordami di disdirlo", data: `pr:${k}` }]);
  rows.push([{ text: "Oggi", data: "c:oggi" }, ...BACK]);
  return rows;
}
