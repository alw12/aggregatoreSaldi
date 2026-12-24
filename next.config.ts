import type { NextConfig } from "next";

/**
 * Da dove il browser può caricare e a chi può parlare la pagina: solo Saldi stesso. Gli script in linea restano
 * permessi perché Next ci scrive i dati della pagina; con `connect-src` e `img-src` chiusi, però, un testo malevolo
 * arrivato da una banca non saprebbe dove mandare i saldi. Niente `form-action`: il consenso OAuth e il collegamento
 * delle banche rimandano ad altri siti. In sviluppo no: Next usa eval e WebSocket.
 */
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data: blob:",
  "connect-src 'self' blob: data:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
].join("; ");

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
          ...(process.env.NODE_ENV === "production" ? [{ key: "Content-Security-Policy", value: CSP }] : []),
        ],
      },
    ];
  },
};

export default nextConfig;
