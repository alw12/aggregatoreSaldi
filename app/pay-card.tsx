"use client";

import Link from "next/link";
import { useLayoutEffect, useRef, useState, ViewTransition } from "react";
import { TiltCard } from "./tilt-card";

type Face = {
  /** Posizione nell'elenco: decide il colore. */
  i: number;
  name: string;
  last4: string | null;
  label: string;
  amount: string;
  available?: string | null;
};

// La carta appena toccata: lo scheletro della pagina che arriva la mostra subito, e la pagina la porta in vista
let opened: { id: string; face: Face; done: boolean } | null = null;

function CardFace({ i, name, last4, label, amount, available }: Face) {
  return (
    <TiltCard className={`pay-card v${(i % 3) + 1}`}>
      <div className="pay-card-top">
        <span className="pay-card-name">{name}</span>
        <span className="pay-card-chip" aria-hidden />
      </div>
      <span className="pay-card-num">{last4 ? `•••• ${last4}` : "•••• ••••"}</span>
      <div className="pay-card-figs">
        <span>
          <small>{label}</small>
          <strong>{amount}</strong>
        </span>
        {available && (
          <span className="avail">
            <small>Disponibile</small>
            <strong>{available}</strong>
          </span>
        )}
      </div>
    </TiltCard>
  );
}

/** Lo stesso nome nelle due pagine: React sposta e allarga la carta dall'una all'altra ("Tra le pagine" in globals.css). */
const Morph = ({ id, children }: { id: string; children: React.ReactNode }) => (
  <ViewTransition name={`carta-${id}`} share="card-morph" default="none">
    {children}
  </ViewTransition>
);

/**
 * Una carta di pagamento disegnata. Con `href` e `id` si tocca e si apre nella pagina collegata (l’elenco delle carte ↔
 * il dettaglio di una): la carta non sparisce, si sposta al suo posto nel dettaglio.
 */
export function PayCard({ id, href, hint, ...face }: Face & { id?: string; href?: string; hint?: string }) {
  const el = useRef<HTMLAnchorElement>(null);
  useLayoutEffect(() => {
    if (!id || opened?.id !== id || opened.done) return;
    opened.done = true;
    const show = () => el.current?.scrollIntoView({ block: "center", behavior: "instant" });
    show();
    // Se la pagina arriva senza passare dallo scheletro, Next la riporta in cima subito dopo: si ripete a fine commit
    queueMicrotask(show);
  }, [id]);

  if (!id || !href) return <CardFace {...face} />;
  return (
    <Morph id={id}>
      <Link ref={el} href={href} className="pay-card-link" aria-label={`${face.name}: ${hint}`} onClick={() => (opened = { id, face, done: false })}>
        <CardFace {...face} />
      </Link>
    </Morph>
  );
}

/** Nello scheletro: la carta appena toccata, ferma in cima finché arriva la pagina. */
export function PayCardGhost() {
  const [card] = useState(() => (opened && !opened.done ? opened : null));
  if (!card) return null;
  return (
    <Morph id={card.id}>
      <div className="pay-card-ghost">
        <CardFace {...card.face} />
      </div>
    </Morph>
  );
}
