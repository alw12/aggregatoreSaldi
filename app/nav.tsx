import Link from "next/link";
import { BottomNav } from "./bottom-nav";
import { Icon } from "./icons";
import { PrivacyToggle } from "./privacy";
import { SubnavScroll } from "./subnav-scroll";
import { NAV, hubOf, locate } from "./nav-items";

/**
 * Testata comune. Due livelli: i gruppi (in alto su web, nella barra in basso su telefono) e,
 * sotto, le pagine del gruppo in cui sei; per le pagine affini, le schede per passare dall'una all'altra.
 * A destra cerca, privacy, aggiorna ed esci.
 */
export function Nav({ current }: { current: string }) {
  const { group, item } = locate(current);
  const hub = hubOf(current);
  const here = `/${current.split("/")[1] ?? ""}`;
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
          <Link className="btn btn-quiet icon-btn" href="/movimenti?cerca=1" title="Cerca tra i movimenti">
            <Icon name="search" size={20} />
            <span className="sr-only">Cerca tra i movimenti</span>
          </Link>
          <PrivacyToggle />
          <form method="post" action="/api/refresh">
            <button className="btn btn-quiet icon-btn" type="submit" title="Rileggi saldi e prezzi">
              <Icon name="refresh" size={20} />
              <span className="tool-label">Aggiorna</span>
            </button>
          </form>
          <form method="post" action="/api/logout">
            <button className="btn btn-quiet icon-btn" type="submit" title="Esci">
              <Icon name="logout" size={20} />
              <span className="sr-only">Esci</span>
            </button>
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
      {hub && (
        <nav className="hubtabs" aria-label={item?.label ?? "Schede"}>
          {hub.map((i) => (
            <Link key={i.href} href={i.href} className="hubtab" aria-current={i.href === here ? "page" : undefined}>
              {i.label}
            </Link>
          ))}
        </nav>
      )}
      <SubnavScroll />
      <BottomNav active={group.key} />
    </header>
  );
}
