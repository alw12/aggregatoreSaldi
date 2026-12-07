import Link from "next/link";
import type { CSSProperties } from "react";
import { NAV, type NavGroup } from "./nav-items";
import { Icon, type IconName } from "./icons";

const ICONS: Record<NavGroup["key"], IconName> = {
  riepilogo: "home",
  spese: "arrows",
  patrimonio: "chart",
  futuro: "target",
  strumenti: "grid",
};

/** Barra in basso su telefono: i gruppi; le pagine del gruppo sono nella riga sotto la testata. */
export function BottomNav({ active }: { active: NavGroup["key"] }) {
  return (
    <nav className="tabbar" aria-label="Gruppi di sezioni" style={{ "--tabs": NAV.length } as CSSProperties}>
      {NAV.map((g) => (
        <Link key={g.key} href={g.items[0].href} className="tab" aria-current={g.key === active ? "true" : undefined}>
          <Icon name={ICONS[g.key]} />
          <span>{g.label}</span>
        </Link>
      ))}
    </nav>
  );
}
