import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";
import { RevealOnView } from "./reveal-on-view";

// Font nel repo (Geist e Geist Mono, OFL): la build non dipende da Google Fonts
const sans = localFont({ src: "./fonts/Geist-Variable.woff2", weight: "100 900", variable: "--font-sans", display: "swap" });
// Mono per date, meta e i segni del libretto (+ − =)
const mono = localFont({ src: "./fonts/GeistMono-Variable.woff2", weight: "100 900", variable: "--font-mono", display: "swap" });

export const metadata: Metadata = {
  title: "Saldi",
  description: "Tutti i conti in un posto",
  robots: { index: false, follow: false },
  appleWebApp: { capable: true, title: "Saldi", statusBarStyle: "default" },
  icons: { icon: "/icons/icon-192.png", apple: "/icons/apple-touch-icon.png" },
};

// Prima del primo disegno: applica "nascondi importi" salvato da PrivacyToggle (app/privacy.tsx)
const PRIVACY_BOOT = `try{if(localStorage.getItem("saldi:private")==="1")document.documentElement.dataset.private="1"}catch(e){}`;

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover", // la barra in basso usa env(safe-area-inset-bottom)
  themeColor: "#0a0b11", // il fondo blu notte dell'app (--bg in globals.css)
  colorScheme: "dark",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // data-private è impostato dallo script prima di React
    <html lang="it" className={`${sans.variable} ${mono.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: PRIVACY_BOOT }} />
      </head>
      <body>
        {children}
        <RevealOnView />
      </body>
    </html>
  );
}
