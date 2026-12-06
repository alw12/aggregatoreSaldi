import Link from "next/link";
import type { ReactNode } from "react";
import { NAV, type NavGroup } from "./nav-items";

const icon = (d: ReactNode) => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    {d}
  </svg>
);

const ICONS: Record<NavGroup["key"], ReactNode> = {
  riepilogo: icon(<><path d="M3 11l9-7 9 7" /><path d="M5 10v10h14V10" /></>),
  spese: icon(<><path d="M7 4v16M3 16l4 4 4-4M17 20V4M13 8l4-4 4 4" /></>),
  patrimonio: icon(<><path d="M3 17l6-6 4 4 8-8" /><path d="M15 7h6v6" /></>),
  futuro: icon(<><path d="M12 3v3M12 18v3M3 12h3M18 12h3" /><circle cx="12" cy="12" r="5" /><path d="M12 10v2l1.5 1.5" /></>),
  strumenti: icon(<><rect x="4" y="4" width="6" height="6" rx="1.5" /><rect x="14" y="4" width="6" height="6" rx="1.5" /><rect x="4" y="14" width="6" height="6" rx="1.5" /><rect x="14" y="14" width="6" height="6" rx="1.5" /></>),
};

/** Barra in basso su telefono: i gruppi; le pagine del gruppo sono nella riga sotto la testata. */
export function BottomNav({ active }: { active: NavGroup["key"] }) {
  return (
    <nav className="tabbar" aria-label="Gruppi di sezioni">
      {NAV.map((g) => (
        <Link key={g.key} href={g.items[0].href} className="tab" aria-current={g.key === active ? "true" : undefined}>
          {ICONS[g.key]}
          <span>{g.label}</span>
        </Link>
      ))}
    </nav>
  );
}
