import { Children, Fragment, cloneElement, isValidElement, type ReactElement, type ReactNode, type SVGProps } from "react";

/**
 * Icone a tratto, 24×24, che prendono il colore del testo: un solo stile in tutta l'app. Ogni tratto ha
 * lunghezza 1 (pathLength), così il CSS lo può disegnare da zero quando la voce si accende ("Icone vive" in
 * globals.css); i tratteggi veri (stroke-dasharray) restano come sono.
 */
const drawable = (d: ReactNode): ReactNode =>
  Children.map(isValidElement<{ children?: ReactNode }>(d) && d.type === Fragment ? d.props.children : d, (c) =>
    isValidElement<SVGProps<SVGElement>>(c) && !c.props.strokeDasharray ? cloneElement(c as ReactElement<SVGProps<SVGElement>>, { pathLength: 1 }) : c,
  );

const svg = (name: string, d: ReactNode, size = 22) => (
  <svg className={`ico ico-${name}`} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    {drawable(d)}
  </svg>
);

const PATHS = {
  bank: <><path d="M3 10l9-6 9 6" /><path d="M5 10v8M9.5 10v8M14.5 10v8M19 10v8" /><path d="M3 20h18" /></>,
  wallet: <><path d="M19 7V5.5A1.5 1.5 0 0 0 17.5 4h-12A2.5 2.5 0 0 0 3 6.5v11A2.5 2.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V15" /><path d="M21 9h-5a3 3 0 0 0 0 6h5V9z" /><circle cx="16.5" cy="12" r=".6" fill="currentColor" /></>,
  chart: <><path d="M3 17l6-6 4 4 8-8" /><path d="M15 7h6v6" /></>,
  ticket: <><path d="M4 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-2a2 2 0 0 0 0-4V7z" /><path d="M10 5v14" strokeDasharray="2 2.5" /></>,
  umbrella: <><path d="M3 12a9 9 0 0 1 18 0H3z" /><path d="M12 12v6a2 2 0 0 0 4 0" /><path d="M12 3v0" /></>,
  card: <><rect x="3" y="5" width="18" height="14" rx="3" /><path d="M3 10h18M7 15h4" /></>,
  shield: <><path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6l7-3z" /><path d="M9 12l2 2 4-4" /></>,
  flame: <><path d="M12 21c-3.9 0-7-2.8-7-6.5 0-3 2-5 3.5-6.5.3 2 1.3 3 2.5 3.5C11 8 12.5 5 15 3c0 3 4 5.5 4 11 0 4-3.1 7-7 7z" /><path d="M12 21c-1.7 0-3-1.2-3-2.8 0-1.6 1.5-2.7 3-4.2 1.5 1.5 3 2.6 3 4.2 0 1.6-1.3 2.8-3 2.8z" /></>,
  home: <><path d="M3 11l9-7 9 7" /><path d="M5 10v10h14V10" /></>,
  arrows: <><path d="M7 4v16M3 16l4 4 4-4" /><path d="M17 20V4M13 8l4-4 4 4" /></>,
  target: <><path d="M12 3v3M12 18v3M3 12h3M18 12h3" /><circle cx="12" cy="12" r="5" /><path d="M12 10v2l1.5 1.5" /></>,
  search: <><circle cx="11" cy="11" r="6.5" /><path d="M16 16l4.5 4.5" /></>,
  refresh: <><path d="M20 11a8 8 0 0 0-14.5-4.5L4 8" /><path d="M4 4v4h4" /><path d="M4 13a8 8 0 0 0 14.5 4.5L20 16" /><path d="M20 20v-4h-4" /></>,
  logout: <><path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4" /><path d="M10 16l-4-4 4-4M6 12h10" /></>,
  send: <><path d="M21 3L10 14" /><path d="M21 3l-7 18-4-7-7-4 18-7z" /></>,
  plus: <><path d="M12 5v14M5 12h14" /></>,
  report: <><path d="M6 3h9l4 4v13a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z" /><path d="M9 17v-3M12 17v-6M15 17v-4" /></>,
  list: <><path d="M9 6h11M9 12h11M9 18h11" /><circle cx="4.5" cy="6" r=".8" fill="currentColor" /><circle cx="4.5" cy="12" r=".8" fill="currentColor" /><circle cx="4.5" cy="18" r=".8" fill="currentColor" /></>,
  calendar: <><rect x="3.5" y="5" width="17" height="15" rx="3" /><path d="M3.5 10h17M8 3v4M16 3v4" /></>,
  tag: <><path d="M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9-9-9z" /><circle cx="7.5" cy="7.5" r="1.2" fill="currentColor" /></>,
  coins: <><circle cx="9" cy="9" r="6" /><path d="M15.5 9.2A6 6 0 1 1 9.2 15.5" /></>,
  trophy: <><path d="M8 4h8v5a4 4 0 0 1-8 0V4z" /><path d="M8 6H5v1a3 3 0 0 0 3 3M16 6h3v1a3 3 0 0 1-3 3" /><path d="M12 13v4M9 20h6" /></>,
  pin: <><path d="M12 21s-6-5.5-6-11a6 6 0 0 1 12 0c0 5.5-6 11-6 11z" /><circle cx="12" cy="10" r="2" /></>,
  repeat: <><path d="M4 11V9a3 3 0 0 1 3-3h12M16 3l3 3-3 3" /><path d="M20 13v2a3 3 0 0 1-3 3H5M8 21l-3-3 3-3" /></>,
  cart: <><path d="M3 4h2l2.4 11h10.2L20 8H6.2" /><circle cx="9" cy="19.5" r="1.2" /><circle cx="17" cy="19.5" r="1.2" /></>,
  receipt: <><path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3z" /><path d="M9 8h6M9 12h6" /></>,
  suitcase: <><rect x="3.5" y="7" width="17" height="12" rx="2.5" /><path d="M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M3.5 12h17" /></>,
  grid: <><rect x="4" y="4" width="6" height="6" rx="1.5" /><rect x="14" y="4" width="6" height="6" rx="1.5" /><rect x="4" y="14" width="6" height="6" rx="1.5" /><rect x="14" y="14" width="6" height="6" rx="1.5" /></>,
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size }: { name: IconName; size?: number }) {
  return svg(name, PATHS[name], size);
}

/** Tono di una bolla: le voci del patrimonio (s1…s5) o il rosso di debiti e carte. */
export type Tone = "s1" | "s2" | "s3" | "s4" | "s5" | "neg" | "warn";

/** Icona in un cerchio del colore della sua voce, come nelle app delle banche. */
export function IconBubble({ name, tone }: { name: IconName; tone: Tone }) {
  return (
    <span className={`icon-bubble tone-${tone}`} aria-hidden>
      <Icon name={name} size={20} />
    </span>
  );
}
