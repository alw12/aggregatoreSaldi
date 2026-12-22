import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Pagine unite ad altre: i vecchi indirizzi (segnalibri, app installata) portano a quella nuova
  async redirects() {
    return [
      { source: "/essenziale", destination: "/", permanent: false },
      { source: "/live", destination: "/", permanent: false },
      { source: "/grafici", destination: "/andamento", permanent: false },
      // Pagine unite a dicembre 2026: mese, anno, carta ed etichetta scelti (?mese=, ?anno=, ?t=) restano nell'indirizzo
      { source: "/salute", destination: "/andamento", permanent: false },
      { source: "/report", destination: "/bilancio", permanent: false },
      { source: "/anno", destination: "/bilancio/anno", permanent: false },
      { source: "/budget", destination: "/bilancio/budget", permanent: false },
      { source: "/risparmi", destination: "/bilancio/anno#risparmi", permanent: false },
      { source: "/abbonamenti", destination: "/ricorrenti", permanent: false },
      { source: "/costo-conti", destination: "/ricorrenti#costi", permanent: false },
      { source: "/investimenti", destination: "/portfolio", permanent: false },
      { source: "/spese-carte", destination: "/carte", permanent: false },
      { source: "/etichette", destination: "/categorie/etichette", permanent: false },
      // I bonifici da Saldi sono stati tolti
      { source: "/bonifici", destination: "/", permanent: false },
    ];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "no-referrer" },
        ],
      },
    ];
  },
};

export default nextConfig;
