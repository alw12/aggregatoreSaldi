/** Le sezioni dell'app in cinque gruppi: le stesse in testata (web) e nella barra in basso (telefono). */
export type NavItem = { href: string; label: string };
export type NavGroup = { key: "riepilogo" | "spese" | "patrimonio" | "futuro" | "strumenti"; label: string; items: NavItem[] };

export const NAV: NavGroup[] = [
  {
    // Come stai oggi, a colpo d'occhio
    key: "riepilogo",
    label: "Riepilogo",
    items: [
      { href: "/", label: "Panoramica" },
      { href: "/essenziale", label: "Essenziale" },
      { href: "/live", label: "Live" },
      { href: "/grafici", label: "Grafici" },
      { href: "/report", label: "Report" },
    ],
  },
  {
    // Dove vanno i soldi e cosa sta per uscire
    key: "spese",
    label: "Spese",
    items: [
      { href: "/movimenti", label: "Movimenti" },
      { href: "/budget", label: "Budget" },
      { href: "/abbonamenti", label: "Abbonamenti" },
      { href: "/scadenze", label: "Scadenze" },
      { href: "/auto", label: "Auto" },
      { href: "/730", label: "Spese 730" },
    ],
  },
  {
    // Quello che hai e quello che devi
    key: "patrimonio",
    label: "Patrimonio",
    items: [
      { href: "/conti", label: "Conti" },
      { href: "/investimenti", label: "Investimenti" },
      { href: "/portfolio", label: "Portafoglio" },
      { href: "/buoni", label: "Buoni" },
      { href: "/beni", label: "Beni" },
      { href: "/carte", label: "Carte" },
      { href: "/debiti", label: "Debiti" },
    ],
  },
  {
    // Il lavoro di oggi e i soldi di domani
    key: "futuro",
    label: "Futuro",
    items: [
      { href: "/stipendio", label: "Stipendio" },
      { href: "/pensione", label: "Pensione" },
      { href: "/obiettivi", label: "Obiettivi" },
      { href: "/consigli", label: "Verso il milione" },
    ],
  },
  {
    // Azioni e impostazioni
    key: "strumenti",
    label: "Strumenti",
    items: [
      { href: "/bonifici", label: "Bonifici" },
      { href: "/avvisi", label: "Avvisi" },
      { href: "/connect", label: "Collega banca" },
      { href: "/claude", label: "Claude" },
    ],
  },
];

// Pagine senza voce propria: si accendono quella e il gruppo da cui ci si arriva
const ALIASES: Record<string, string> = { "/categorie": "/movimenti", "/banca": "/" };

/** Gruppo e voce della pagina `current` (es. "/portfolio"); se non è nel menu, il primo gruppo senza voce accesa. */
export function locate(current: string): { group: NavGroup; item: NavItem | null } {
  const path = ALIASES[`/${current.split("/")[1] ?? ""}`] ?? current;
  for (const group of NAV) {
    const item = group.items.find((i) => (i.href === "/" ? path === "/" : path === i.href || path.startsWith(`${i.href}/`)));
    if (item) return { group, item };
  }
  return { group: NAV[0], item: null };
}
