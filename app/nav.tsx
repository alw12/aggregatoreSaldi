import Link from "next/link";
import { BottomNav } from "./bottom-nav";
import { PrivacyToggle } from "./privacy";
import { SubnavScroll } from "./subnav-scroll";
import { NAV, locate } from "./nav-items";

/**
 * Testata comune. Due livelli: i gruppi (in alto su web, nella barra in basso su telefono) e,
 * sotto, le pagine del gruppo in cui sei. Poi privacy, aggiorna ed esci.
 */
export function Nav({ current }: { current: string }) {
  const { group, item } = locate(current);
  return (
    <header className="masthead">
      <div className="masthead-row">
        <Link href="/" className="wordmark"><span className="logo" aria-hidden>S</span>Saldi</Link>
        <nav className="navgroups" aria-label="Gruppi di sezioni">
          {NAV.map((g) => (
            <Link key={g.key} href={g.items[0].href} className="navgroup-link" aria-current={g.key === group.key ? "true" : undefined}>
              {g.label}
            </Link>
          ))}
        </nav>
        <div className="tools">
          <PrivacyToggle />
          <form method="post" action="/api/refresh">
            <button className="btn btn-quiet" type="submit" title="Rileggi saldi e prezzi">Aggiorna</button>
          </form>
          <form method="post" action="/api/logout">
            <button className="btn btn-quiet" type="submit">Esci</button>
          </form>
        </div>
      </div>
      <nav className="subnav" aria-label={group.label} id="subnav">
        {group.items.map((i) => (
          <Link key={i.href} href={i.href} className="subnav-link" aria-current={i === item ? "page" : undefined}>
            {i.label}
          </Link>
        ))}
      </nav>
      <SubnavScroll />
      <BottomNav active={group.key} />
    </header>
  );
}
