"use client";

import { useEffect } from "react";

/** Registra public/sw.js da ogni pagina: senza, la schermata "Sei offline" ci sarebbe solo per chi ha attivato le notifiche. */
export function ServiceWorker() {
  useEffect(() => {
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
  }, []);
  return null;
}
