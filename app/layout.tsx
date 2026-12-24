import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";
import { FIRST_VISIT_BOOT } from "@/lib/motion";
import { FirstVisit } from "./first-visit";
import { FoldMotion } from "./fold-motion";
import { PageSearch } from "./page-search";
import { RevealOnView } from "./reveal-on-view";
import { ServiceWorker } from "./service-worker";

// Un solo font nel repo (OFL), la build non dipende da Google Fonts (DESIGN.md, "Design system"):
// Geist per tutto, i totali in semibold con le cifre tabellari
const sans = localFont({ src: "./fonts/Geist-Variable.woff2", weight: "100 900", variable: "--font-sans", display: "swap" });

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
  // Il fondo dell'app (--bg in globals.css) nei due temi: segue il telefono
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f3f5f8" },
    { media: "(prefers-color-scheme: dark)", color: "#0b0d12" },
  ],
  colorScheme: "dark light",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // data-private, data-page e data-fresh sono impostati dallo script prima di React
    <html lang="it" className={sans.variable} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: PRIVACY_BOOT + ";" + FIRST_VISIT_BOOT }} />
      </head>
      <body>
        {children}
        <FirstVisit />
        <RevealOnView />
        <FoldMotion />
        <PageSearch />
        <ServiceWorker />
      </body>
    </html>
  );
}
