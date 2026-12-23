/**
 * Le sezioni dell'app in cinque gruppi, per domanda: come sto (Riepilogo), dove vanno i soldi (Spese),
 * cosa ho e cosa devo (Patrimonio), dove sto andando (Futuro), e le impostazioni. Gli stessi gruppi in
 * testata (web) e nella barra in basso (telefono). Le pagine affini stanno sotto una voce sola e si passa
 * dall'una all'altra con le schede in cima alla pagina (HUBS): così ogni pagina è raggiungibile dal menu
 * in al massimo due tocchi, senza righe di voci troppo lunghe sul telefono.
 */
export type NavItem = { href: string; label: string };
export type NavGroup = { key: "riepilogo" | "spese" | "patrimonio" | "futuro" | "impostazioni"; label: string; items: NavItem[] };

export const NAV: NavGroup[] = [
  {
    // Come stai oggi, a colpo d'occhio, cosa sta per arrivare e com'è andata
    key: "riepilogo",
    label: "Riepilogo",
    items: [
      { href: "/", label: "Panoramica" },
      { href: "/salute", label: "Salute" },
      { href: "/previsione", label: "In arrivo" },
      { href: "/andamento", label: "Andamento" },
    ],
  },
  {
    // Dove vanno i soldi: i movimenti, il mese e l'anno, i tetti, le spese fisse, chi ti deve dei soldi
    key: "spese",
    label: "Spese",
    items: [
      { href: "/movimenti", label: "Movimenti" },
      { href: "/report", label: "Report" },
      { href: "/budget", label: "Budget" },
      { href: "/abbonamenti", label: "Spese fisse" },
      { href: "/crediti", label: "Da ricevere" },
    ],
  },
  {
    // Quello che hai e quello che devi
    key: "patrimonio",
    label: "Patrimonio",
    items: [
      { href: "/conti", label: "Conti" },
      { href: "/investimenti", label: "Investimenti" },
      { href: "/debiti", label: "Debiti e carte" },
      { href: "/beni", label: "Beni" },
    ],
  },
  {
    // Il lavoro di oggi e i soldi di domani
    key: "futuro",
    label: "Futuro",
    items: [
      { href: "/obiettivi", label: "Obiettivi" },
      { href: "/consigli", label: "Verso il milione" },
      { href: "/stipendio", label: "Stipendio" },
      { href: "/pensione", label: "Pensione" },
    ],
  },
  {
    // Chi sei e come funziona Saldi: profilo, avvisi, Claude, accesso e copie dei dati
    key: "impostazioni",
    label: "Impostazioni",
    items: [
      { href: "/profilo", label: "Profilo" },
      { href: "/avvisi", label: "Avvisi" },
      { href: "/claude", label: "Claude" },
      { href: "/accesso", label: "Accesso" },
      { href: "/backup", label: "Backup" },
    ],
  },
];

/** Pagine affini sotto una voce del menu: la prima è quella della voce, le altre si aprono dalle schede. */
export const HUBS: NavItem[][] = [
  [
    { href: "/previsione", label: "Saldo previsto" },
    { href: "/scadenze", label: "Scadenze" },
    { href: "/posso", label: "Posso permettermelo?" },
  ],
  [
    { href: "/movimenti", label: "Movimenti" },
    { href: "/categorie", label: "Categorie e regole" },
    { href: "/etichette", label: "Etichette" },
  ],
  [
    { href: "/report", label: "Il mese" },
    { href: "/anno", label: "Il tuo anno" },
  ],
  [
    { href: "/abbonamenti", label: "Abbonamenti" },
    { href: "/costo-conti", label: "Costo dei conti" },
    { href: "/risparmi", label: "Risparmi ottenuti" },
  ],
  [
    { href: "/conti", label: "I tuoi conti" },
    { href: "/connect", label: "Collega banca" },
    { href: "/importa", label: "Importa estratto conto" },
  ],
  [
    { href: "/investimenti", label: "Riepilogo" },
    { href: "/portfolio", label: "Portafoglio" },
    { href: "/buoni", label: "Buoni postali" },
  ],
  [
    { href: "/debiti", label: "Debiti" },
    { href: "/carte", label: "Carte di credito" },
    { href: "/spese-carte", label: "Spese per carta" },
  ],
  [
    { href: "/beni", label: "Beni" },
    { href: "/auto", label: "Auto" },
  ],
  [
    { href: "/stipendio", label: "Stipendio" },
    { href: "/buoni-pasto", label: "Buoni pasto" },
    { href: "/730", label: "Spese 730" },
  ],
];

const top = (path: string) => `/${path.split("/")[1] ?? ""}`;

// Pagine senza voce propria: si accendono quella e il gruppo da cui ci si arriva
const ALIASES: Record<string, string> = {
  "/banca": "/",
  "/conto": "/",
  "/scontrini": "/movimenti",
  "/aggiungi": "/movimenti",
  ...Object.fromEntries(HUBS.flatMap((hub) => hub.slice(1).map((i) => [i.href, hub[0].href]))),
};

/** Le schede della pagina `current`, se fa parte di un gruppo di pagine affini. */
export function hubOf(current: string): NavItem[] | null {
  return HUBS.find((hub) => hub.some((i) => i.href === top(current))) ?? null;
}

/** Gruppo e voce della pagina `current` (es. "/portfolio"); se non è nel menu, il primo gruppo senza voce accesa. */
export function locate(current: string): { group: NavGroup; item: NavItem | null } {
  const path = ALIASES[top(current)] ?? current;
  for (const group of NAV) {
    const item = group.items.find((i) => (i.href === "/" ? path === "/" : path === i.href || path.startsWith(`${i.href}/`)));
    if (item) return { group, item };
  }
  return { group: NAV[0], item: null };
}

/** Verso dove scorre la pagina: una voce più a destra nel menu va avanti, una più a sinistra torna indietro. */
export function navDirection(from: number, to: number): string[] | undefined {
  if (from < 0 || to < 0 || from === to) return undefined;
  return [to > from ? "nav-forward" : "nav-back"];
}
