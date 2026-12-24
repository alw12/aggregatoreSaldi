import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Una pagina appena vista si riapre subito, senza rifare la strada fino al server. Una modifica (modulo o
  // router.refresh) svuota comunque questa memoria
  experimental: { staleTimes: { dynamic: 30 } },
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
