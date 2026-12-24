import { locate } from "@/app/nav-items";

/**
 * Le pagine che si trovano dalla lente in testata: titolo e parole con cui le si potrebbe cercare (senza accenti,
 * minuscole). Una pagina nuova va aggiunta qui: lo controlla test/page-search.test.ts.
 */
const PAGES: [href: string, title: string, words: string][] = [
  ["/", "Panoramica", "home inizio totale saldo patrimonio netto autonomia"],
  ["/movimenti", "Movimenti", "spese transazioni operazioni pagamenti entrate uscite bonifici giroconti"],
  ["/aggiungi", "Aggiungi spesa", "nuova contanti inserisci registra segna"],
  ["/previsione", "Saldo previsto", "previsione in arrivo futuro liquidita fine mese prossimi giorni soglia"],
  ["/scadenze", "Scadenze", "calendario bollo assicurazione revisione tasse promemoria addebiti in arrivo"],
  ["/posso", "Posso permettermelo?", "acquisto comprare simula simulazione"],
  ["/andamento", "Andamento", "grafico grafici storico tempo patrimonio"],
  ["/salute", "Salute finanziaria", "voto punteggio"],
  ["/report", "Report", "mese mensile riepilogo entrate uscite risparmio confronto"],
  ["/anno", "Il tuo anno", "annuale riepilogo wrapped"],
  ["/budget", "Budget", "tetto limite limiti spesa mese autonomia"],
  ["/abbonamenti", "Abbonamenti", "spese fisse ricorrenti bollette palestra disdetta netflix"],
  ["/costo-conti", "Costo dei conti", "commissioni canone banca bollo prelievi spese fisse"],
  ["/risparmi", "Risparmi ottenuti", "tagli disdette spese fisse"],
  ["/crediti", "Da ricevere", "crediti prestiti amici divisa diviso chi mi deve soldi"],
  ["/categorie", "Categorie e regole", "categoria regola ristoranti spesa"],
  ["/categorie/altro", "Riordina “Altro”", "categorie senza categoria sistemare"],
  ["/etichette", "Etichette", "etichetta tag viaggio viaggi vacanza"],
  ["/scontrini", "Scontrini e garanzie", "scontrino foto garanzia reso ricevuta"],
  ["/conti", "Conti", "conto banca banche iban manuale saldo"],
  ["/connect", "Collega una banca", "collegare aggiungi conto ricollega psd2 consenso"],
  ["/importa", "Importa estratto conto", "file csv excel carica"],
  ["/investimenti", "Investimenti", "etf azioni crypto rendimento"],
  ["/portfolio", "Portafoglio", "portfolio etf azioni crypto scalable posizioni investimenti"],
  ["/buoni", "Buoni postali", "fruttiferi poste bfp investimenti"],
  ["/debiti", "Debiti", "prestito prestiti mutuo rata rate finanziamento estinzione"],
  ["/carte", "Carte di credito", "carta plafond addebito"],
  ["/spese-carte", "Spese per carta", "carte bancomat debito"],
  ["/beni", "Beni", "casa oggetti valore proprieta"],
  ["/auto", "Auto", "macchina carburante benzina pedaggi bollo assicurazione manutenzione"],
  ["/obiettivi", "Obiettivi", "obiettivo traguardo risparmio fondo emergenza"],
  ["/consigli", "Verso il milione", "consigli interesse composto risparmio"],
  ["/stipendio", "Stipendio", "cedolino cedolini busta paga lavoro lordo netto tfr"],
  ["/buoni-pasto", "Buoni pasto", "ticket mensa"],
  ["/730", "Spese 730", "tasse detrazioni dichiarazione farmacia medico spese mediche"],
  ["/pensione", "Pensione", "fondo pensione inps previdenza"],
  ["/profilo", "Profilo", "nome foto avatar impostazioni"],
  ["/avvisi", "Avvisi", "notifiche push telegram allarmi impostazioni"],
  ["/claude", "Claude", "ai assistente connettore mcp impostazioni"],
  ["/accesso", "Accesso", "face id passkey password login impronta sicurezza impostazioni"],
  ["/backup", "Backup", "copia esporta ripristina dati impostazioni"],
];

export type PageHit = { href: string; title: string; group: string };

export const normalize = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const INDEX = PAGES.map(([href, title, words]) => {
  const name = normalize(title);
  const hit: PageHit = { href, title, group: locate(href).group.label };
  return { hit, name, titleWords: name.split(" "), words: words.split(" ") };
});

/** Una lettera sbagliata, mancante o di troppo: "abonamenti" trova Abbonamenti. */
function oneTypo(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  let ea = a.length;
  let eb = b.length;
  while (ea > i && eb > i && a[ea - 1] === b[eb - 1]) {
    ea--;
    eb--;
  }
  return ea - i <= 1 && eb - i <= 1;
}

/** Le pagine per `query`, dalla più adatta; senza testo, tutte nell'ordine qui sopra. */
export function searchPages(query: string): PageHit[] {
  const q = normalize(query);
  if (!q) return INDEX.map((p) => p.hit);
  const tokens = q.split(" ");
  const score = (p: (typeof INDEX)[number]): number => {
    if (p.name === q) return 100;
    let total = p.name.startsWith(q) ? 10 : 0;
    for (const t of tokens) {
      // Ogni parola scritta deve trovare qualcosa: prima nel titolo, poi tra le parole, poi con un errore di battitura
      if (p.titleWords.some((w) => w.startsWith(t))) total += 4;
      else if (p.words.includes(t)) total += 3;
      else if (p.words.some((w) => w.startsWith(t))) total += 2;
      else if (t.length >= 5 && [...p.titleWords, ...p.words].some((w) => oneTypo(t, w))) total += 1;
      else return 0;
    }
    return total;
  };
  return INDEX.map((p) => ({ p, s: score(p) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s)
    .map((x) => x.p.hit);
}
