import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Pagine unite ad altre: i vecchi indirizzi (segnalibri, app installata) portano a quella nuova
  async redirects() {
    return [
      { source: "/essenziale", destination: "/", permanent: false },
      { source: "/live", destination: "/", permanent: false },
      { source: "/grafici", destination: "/andamento", permanent: false },
      // I bonifici da Saldi sono stati tolti
      { source: "/bonifici", destination: "/", permanent: false },
    ];
  },
};

export default nextConfig;
