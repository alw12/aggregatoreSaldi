import Link from "next/link";
import { Suspense } from "react";
import { ProfileAvatar } from "./profile-avatar";
import { BottomNav } from "./bottom-nav";
import { Icon } from "./icons";
import { PrivacyToggle } from "./privacy";
import { SubnavScroll } from "./subnav-scroll";
import { NAV, hubOf, locate, navDirection } from "./nav-items";

/** La voce accesa ha un nome per la transizione: tra una pagina e l'altra scivola sulla nuova voce. */
const active = (name: string, on: boolean) => (on ? { viewTransitionName: name } : undefined);

/**
 * Testata comune. Due livelli: i gruppi (in alto su web, nella barra in basso su telefono) e,
 * sotto, le pagine del gruppo in cui sei; per le pagine affini, le schede per passare dall'una all'altra.
 * A destra cerca, privacy, aggiorna ed esci.
 */
export function Nav({ current }: { current: string }) {
  const { group, item } = locate(current);
  const hub = hubOf(current);
  const here = `/${current.split("/")[1] ?? ""}`;
  const groupAt = NAV.indexOf(group);
  const itemAt = item ? group.items.indexOf(item) : -1;
  const hubAt = hub ? hub.findIndex((i) => i.href === here) : -1;
  return (
    <>
    {/* La testata resta ferma mentre la pagina sotto cambia (globals.css, "Tra le pagine") */}
    <header className="masthead" style={{ viewTransitionName: "masthead" }}>
      <div className="masthead-row">
        <Link href="/" className="wordmark"><span className="logo" aria-hidden>S</span>Saldi</Link>
        <nav className="navgroups" aria-label="Gruppi di sezioni">
          {NAV.map((g, i) => (
            <Link
              key={g.key}
              href={g.items[0].href}
              className="navgroup-link"
              aria-current={g.key === group.key ? "true" : undefined}
              transitionTypes={navDirection(groupAt, i)}
              style={active("nav-group", g.key === group.key)}
            >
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
          <Suspense fallback={<ProfileAvatar.Fallback />}>
            <ProfileAvatar />
          </Suspense>
          <form method="post" action="/api/refresh">
            <button className="btn btn-quiet icon-btn" type="submit" title="Rileggi saldi e prezzi">
              <Icon name="refresh" size={20} />
              <span className="sr-only">Rileggi saldi e prezzi</span>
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
        {group.items.map((i, k) => (
          <Link
            key={i.href}
            href={i.href}
            className="subnav-link"
            aria-current={i === item ? "page" : undefined}
            transitionTypes={navDirection(itemAt, k)}
            style={active("nav-sub", i === item)}
          >
            {i.label}
          </Link>
        ))}
      </nav>
      {hub && (
        <nav className="hubtabs" aria-label={item?.label ?? "Schede"}>
          {hub.map((i, k) => (
            <Link
              key={i.href}
              href={i.href}
              className="hubtab"
              aria-current={i.href === here ? "page" : undefined}
              transitionTypes={navDirection(hubAt, k)}
              style={active("nav-hub", i.href === here)}
            >
              {i.label}
            </Link>
          ))}
        </nav>
      )}
      <SubnavScroll />
    </header>
    {/* Fuori dalla testata: la testata ha un nome di transizione e farebbe da limite al vetro (niente sfocatura) */}
    <BottomNav active={group.key} />
    </>
  );
}
