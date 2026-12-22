import type { ReactNode } from "react";
import { Nav } from "./nav";

/**
 * Scheletri di caricamento: ogni sezione mostra subito la forma della sua pagina (titolo, riquadri, grafico,
 * elenco…) con un riflesso che scorre, e il menu già acceso sulla voce giusta. Usati dai loading.tsx.
 */
export type SkBlock =
  | "hero" // il totale grande della Panoramica, con le pastiglie
  | "quick" // le quattro azioni rapide
  | "tiles2"
  | "tiles3"
  | "tiles4"
  | "chart" // un riquadro con un grafico
  | "duo" // due grafici affiancati
  | "bars" // un riquadro con barre orizzontali
  | "list" // un riquadro con righe
  | "groups" // righe apribili (Dove sono i soldi)
  | "search" // ricerca, filtri e pastiglie dei Movimenti
  | "days" // movimenti raggruppati per giorno
  | "pills" // scelta del mese o del periodo
  | "form" // un modulo chiuso ("+ Aggiungi")
  | "card";

const Tile = () => (
  <div className="sk-tile">
    <span className="sk sk-line w40" />
    <span className="sk sk-num" />
    <span className="sk sk-line w60" />
  </div>
);

const Rows = ({ n, dot = true }: { n: number; dot?: boolean }) => (
  <>
    {Array.from({ length: n }, (_, i) => (
      <div key={i} className="sk-row">
        {dot && <span className="sk sk-dot" />}
        <span className="sk-col">
          <span className={`sk sk-line ${["w60", "w40", "w70", "w50"][i % 4]}`} />
          <span className="sk sk-line sm w30" />
        </span>
        <span className="sk sk-line w20" />
      </div>
    ))}
  </>
);

function Block({ kind }: { kind: SkBlock }) {
  switch (kind) {
    case "hero":
      return (
        <div className="sk-hero-wrap">
          <span className="sk sk-line w30" />
          <span className="sk sk-hero" />
          <span className="sk-chips">
            <span className="sk sk-chip" />
            <span className="sk sk-chip" />
            <span className="sk sk-chip" />
          </span>
        </div>
      );
    case "quick":
      return (
        <div className="sk-quick">
          {[0, 1, 2, 3].map((i) => (
            <span key={i} className="sk-quick-item">
              <span className="sk sk-circle" />
              <span className="sk sk-line sm w60" />
            </span>
          ))}
        </div>
      );
    case "tiles2":
    case "tiles3":
    case "tiles4":
      return (
        <div className="sk-tiles">
          {Array.from({ length: Number(kind.slice(5)) }, (_, i) => <Tile key={i} />)}
        </div>
      );
    case "chart":
      return (
        <div className="sk-card">
          <span className="sk sk-line w30 lg" />
          <span className="sk sk-line sm w50" />
          <span className="sk sk-chart" />
        </div>
      );
    case "duo":
      return (
        <div className="sk-duo">
          {[0, 1].map((i) => (
            <div key={i} className="sk-card">
              <span className="sk sk-line w40 lg" />
              <span className="sk sk-chart short" />
            </div>
          ))}
        </div>
      );
    case "bars":
      return (
        <div className="sk-card">
          <span className="sk sk-line w30 lg" />
          {["w70", "w50", "w40", "w20"].map((w) => (
            <span key={w} className="sk-bar-row">
              <span className="sk sk-line sm w40" />
              <span className={`sk sk-track ${w}`} />
            </span>
          ))}
        </div>
      );
    case "list":
      return (
        <div className="sk-card">
          <span className="sk sk-line w30 lg" />
          <Rows n={5} />
        </div>
      );
    case "groups":
      return (
        <div className="sk-card flush">
          {Array.from({ length: 5 }, (_, i) => (
            <div key={i} className="sk-row big">
              <span className="sk sk-bubble" />
              <span className="sk-col">
                <span className={`sk sk-line ${["w40", "w30", "w50"][i % 3]}`} />
                <span className="sk sk-line sm w60" />
              </span>
              <span className="sk sk-line w20" />
            </div>
          ))}
        </div>
      );
    case "search":
      return (
        <div className="sk-search">
          <span className="sk sk-input" />
          <span className="sk-duo tight">
            <span className="sk sk-input" />
            <span className="sk sk-input" />
          </span>
          <span className="sk-chips">
            {[0, 1, 2, 3, 4].map((i) => <span key={i} className="sk sk-chip sm" />)}
          </span>
        </div>
      );
    case "days":
      return (
        <>
          {[3, 2, 3].map((n, i) => (
            <div key={i} className="sk-day">
              <span className="sk-day-head">
                <span className="sk sk-line w30" />
                <span className="sk sk-line w20" />
              </span>
              <div className="sk-card">
                <Rows n={n} dot={false} />
              </div>
            </div>
          ))}
        </>
      );
    case "pills":
      return (
        <span className="sk-chips">
          {[0, 1, 2, 3].map((i) => <span key={i} className="sk sk-chip" />)}
        </span>
      );
    case "form":
      return (
        <div className="sk-card sk-form">
          <span className="sk sk-circle sm" />
          <span className="sk sk-line w40 lg" />
        </div>
      );
    case "card":
      return (
        <div className="sk-card">
          <span className="sk sk-line w30 lg" />
          <span className="sk sk-line w70" />
          <span className="sk sk-line w50" />
        </div>
      );
  }
}

/** La pagina che sta arrivando: testata vera, titolo e blocchi a forma di contenuto. */
export function PageSkeleton({ current, blocks, title = true, lead }: { current: string; blocks: SkBlock[]; title?: boolean; lead?: ReactNode }) {
  return (
    <main className="container" aria-busy="true">
      <Nav current={current} />
      {lead}
      <div className="skeleton" role="status" aria-label="Caricamento">
        {title && (
          <div className="sk-head">
            <span className="sk sk-title" />
            <span className="sk sk-line w70" />
          </div>
        )}
        {blocks.map((b, i) => (
          <Block key={i} kind={b} />
        ))}
      </div>
    </main>
  );
}
