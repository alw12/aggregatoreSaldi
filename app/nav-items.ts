/**
 * Le sezioni dell'app in cinque gruppi: le stesse in testata (web) e nella barra in basso (telefono).
 * Le pagine affini (es. Portafoglio e Buoni) stanno sotto una voce sola e si passa dall'una all'altra
 * con le schede in cima alla pagina (HUBS).
 */
export type NavItem = { href: string; label: string };
export type NavGroup = { key: "riepilogo" | "spese" | "patrimonio" | "futuro" | "strumenti"; label: string; items: NavItem[] };

export const NAV: NavGroup[] = [
  {
    // Come stai oggi, a colpo d'occhio, e come ci sei arrivato
    key: "riepilogo",
    label: "Riepilogo",
    items: [
      { href: "/", label: "Panoramica" },
      { href: "/andamento", label: "Andamento" },
      { href: "/previsione", label: "Previsione" },
      { href: "/salute", label: "Salute finanziaria" },
      { href: "/anno", label: "Il tuo anno" },
    ],
  },
  {
    // Dove vanno i soldi, mese per mese, e cosa sta per uscire
    key: "spese",
    label: "Spese",
    items: [
      { href: "/movimenti", label: "Movimenti" },
      { href: "/report", label: "Report" },
      { href: "/budget", label: "Budget" },
      { href: "/scadenze", label: "Scadenze" },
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
    // Azioni, calcoli e impostazioni
    key: "strumenti",
    label: "Strumenti",
    items: [
      { href: "/auto", label: "Auto" },
      { href: "/730", label: "Spese 730" },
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
    { href: "/conti", label: "Conti manuali" },
    { href: "/costo-conti", label: "Costo dei conti" },
    { href: "/connect", label: "Collega banca" },
  ],
  [
    { href: "/investimenti", label: "Riepilogo" },
    { href: "/portfolio", label: "Portafoglio" },
    { href: "/buoni", label: "Buoni postali" },
  ],
  [
    { href: "/debiti", label: "Debiti" },
    { href: "/carte", label: "Carte di credito" },
    { href: "/crediti", label: "Da ricevere" },
  ],
  [
    { href: "/scadenze", label: "Prossime" },
    { href: "/abbonamenti", label: "Abbonamenti" },
  ],
  [
    { href: "/stipendio", label: "Stipendio" },
    { href: "/buoni-pasto", label: "Buoni pasto" },
  ],
  [
    { href: "/obiettivi", label: "Obiettivi" },
    { href: "/risparmi", label: "Risparmi ottenuti" },
  ],
];

const top = (path: string) => `/${path.split("/")[1] ?? ""}`;

// Pagine senza voce propria: si accendono quella e il gruppo da cui ci si arriva
const ALIASES: Record<string, string> = {
  "/categorie": "/movimenti",
  "/etichette": "/movimenti",
  "/banca": "/",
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
