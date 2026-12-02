"use client";

import { useEffect } from "react";

/** Su telefono la riga delle pagine scorre: porta in vista quella aperta, senza animazione. */
export function SubnavScroll() {
  useEffect(() => {
    const nav = document.getElementById("subnav");
    const active = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!nav || !active || nav.scrollWidth <= nav.clientWidth) return;
    nav.scrollLeft = active.offsetLeft - (nav.clientWidth - active.offsetWidth) / 2;
  }, []);
  return null;
}
