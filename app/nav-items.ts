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
      { href: "/previsione", label: "In arrivo" },
      { href: "/andamento", label: "Andamento" },
    ],
  },
  {
    // Dove vanno i soldi: i movimenti, il mese con l'anno e i tetti, le spese che tornano, chi ti deve dei soldi
    key: "spese",
    label: "Spese",
    items: [
      { href: "/movimenti", label: "Movimenti" },
      { href: "/bilancio", label: "Bilancio" },
      { href: "/ricorrenti", label: "Ricorrenti" },
      { href: "/crediti", label: "Da ricevere" },
    ],
  },
  {
    // Quello che hai e quello che devi
    key: "patrimonio",
    label: "Patrimonio",
    items: [
      { href: "/conti", label: "Conti" },
      { href: "/portfolio", label: "Portafoglio" },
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
  ],
  [
    { href: "/movimenti", label: "Movimenti" },
    { href: "/categorie", label: "Categorie" },
  ],
  [
    { href: "/bilancio", label: "Mese" },
    { href: "/bilancio/anno", label: "Anno" },
    { href: "/bilancio/budget", label: "Budget" },
  ],
  [
    { href: "/conti", label: "Conti manuali" },
    { href: "/connect", label: "Collega banca" },
  ],
  [
    { href: "/portfolio", label: "Portafoglio" },
    { href: "/buoni", label: "Buoni postali" },
  ],
  [
    { href: "/debiti", label: "Debiti" },
    { href: "/carte", label: "Carte" },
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
  ...Object.fromEntries(HUBS.flatMap((hub) => hub.slice(1).filter((i) => top(i.href) === i.href).map((i) => [i.href, hub[0].href]))),
};

/** Le schede della pagina `current`, se fa parte di un gruppo di pagine affini. */
export function hubOf(current: string): NavItem[] | null {
  return HUBS.find((hub) => hub.some((i) => i.href === top(current))) ?? null;
}

/** La scheda accesa: quella della pagina stessa (`/bilancio/anno`) o, per una pagina più interna, quella da cui si apre. */
export function hubTabOf(hub: NavItem[], current: string): number {
  const exact = hub.findIndex((i) => i.href === current);
  return exact >= 0 ? exact : hub.findIndex((i) => i.href === top(current));
}

/** Gruppo e voce della pagina `current` (es. "/buoni"); se non è nel menu, il primo gruppo senza voce accesa. */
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
