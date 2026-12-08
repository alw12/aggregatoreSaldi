import { ViewTransition } from "react";

/**
 * Il passaggio da una pagina all'altra. Il template si rimonta a ogni navigazione, quindi qui entrata e
 * uscita scattano (nel layout no). Le voci del menu dicono la direzione (`nav-forward`/`nav-back`, da
 * app/nav.tsx): la pagina scorre da quella parte. Gli altri link sfumano soltanto. Gli aggiornamenti della
 * stessa pagina (aggiornamento automatico, filtri) non si animano. Il CSS è in globals.css, "Tra le pagine".
 */
const MOTION = { "nav-forward": "nav-forward", "nav-back": "nav-back", default: "page-fade" };

export default function Template({ children }: LayoutProps<"/">) {
  return (
    <ViewTransition enter={MOTION} exit={MOTION} default="none">
      {children}
    </ViewTransition>
  );
}
