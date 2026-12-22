import Link from "next/link";
import { navDirection } from "@/app/nav-items";

const TABS = [
  { href: "/categorie", label: "Categorie e regole" },
  { href: "/categorie/etichette", label: "Etichette" },
];

/** Le due schede di Categorie: come si dividono le spese, e i gruppi fatti a mano (viaggi, lavori in casa…). */
export function CategoryTabs({ current }: { current: "/categorie" | "/categorie/etichette" }) {
  const at = TABS.findIndex((t) => t.href === current);
  return (
    <nav className="periods" aria-label="Categorie">
      {TABS.map((t, i) => (
        <Link key={t.href} className="period" href={t.href} aria-current={i === at ? "page" : undefined} transitionTypes={navDirection(at, i)}>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
