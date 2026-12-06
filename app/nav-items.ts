/** Le sezioni dell'app in quattro gruppi: le stesse in testata (web) e nella barra in basso (telefono). */
export type NavItem = { href: string; label: string };
export type NavGroup = { key: "riepilogo" | "spese" | "patrimonio" | "strumenti"; label: string; items: NavItem[] };

export const NAV: NavGroup[] = [
  {
    key: "riepilogo",
    label: "Riepilogo",
    items: [
      { href: "/", label: "Panoramica" },
      { href: "/essenziale", label: "Essenziale" },
      { href: "/live", label: "Live" },
      { href: "/grafici", label: "Grafici" },
    ],
  },
  {
    key: "spese",
    label: "Spese",
    items: [
      { href: "/movimenti", label: "Movimenti" },
      { href: "/budget", label: "Budget" },
      { href: "/abbonamenti", label: "Abbonamenti" },
      { href: "/scadenze", label: "Scadenze" },
      { href: "/report", label: "Report" },
      { href: "/730", label: "Spese 730" },
      { href: "/auto", label: "Auto" },
    ],
  },
  {
    key: "patrimonio",
    label: "Patrimonio",
    items: [
      { href: "/investimenti", label: "Investimenti" },
      { href: "/portfolio", label: "Portafoglio" },
      { href: "/buoni", label: "Buoni" },
      { href: "/conti", label: "Conti" },
      { href: "/carte", label: "Carte" },
      { href: "/debiti", label: "Debiti" },
      { href: "/beni", label: "Beni" },
      { href: "/stipendio", label: "Stipendio" },
      { href: "/pensione", label: "Pensione" },
    ],
  },
  {
    key: "strumenti",
    label: "Strumenti",
    items: [
      { href: "/bonifici", label: "Bonifici" },
      { href: "/obiettivi", label: "Obiettivi" },
      { href: "/consigli", label: "Verso il milione" },
      { href: "/avvisi", label: "Avvisi" },
      { href: "/claude", label: "Claude" },
      { href: "/connect", label: "Collega banca" },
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
