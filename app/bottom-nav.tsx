import Link from "next/link";
import type { CSSProperties } from "react";
import { NAV, navDirection, type NavGroup } from "./nav-items";
import { Icon, type IconName } from "./icons";
import { TabDraw } from "./tab-draw";

const ICONS: Record<NavGroup["key"], IconName> = {
  riepilogo: "home",
  spese: "arrows",
  patrimonio: "chart",
  futuro: "target",
  impostazioni: "grid",
};

/** Barra in basso su telefono: i gruppi; le pagine del gruppo sono nella riga sotto la testata. */
export function BottomNav({ active }: { active: NavGroup["key"] }) {
  const at = NAV.findIndex((g) => g.key === active);
  return (
    <>
    <div className="tabbar-fade" aria-hidden />
    <nav className="tabbar" aria-label="Gruppi di sezioni" style={{ "--tabs": NAV.length, viewTransitionName: "tabbar" } as CSSProperties}>
      {NAV.map((g, i) => (
        <Link
          key={g.key}
          href={g.items[0].href}
          className="tab"
          aria-current={g.key === active ? "true" : undefined}
          transitionTypes={navDirection(at, i)}
          style={g.key === active ? { viewTransitionName: "nav-tab" } : undefined}
        >
          <Icon name={ICONS[g.key]} />
          <span>{g.label}</span>
        </Link>
      ))}
      <TabDraw active={active} />
    </nav>
    </>
  );
}
