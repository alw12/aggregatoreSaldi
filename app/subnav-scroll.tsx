"use client";

import { useEffect } from "react";

/** Su telefono le righe delle pagine scorrono: porta in vista quella aperta, senza animazione. */
export function SubnavScroll() {
  useEffect(() => {
    for (const nav of document.querySelectorAll<HTMLElement>(".subnav, .hubtabs")) {
      const active = nav.querySelector<HTMLElement>('[aria-current="page"]');
      if (!active || nav.scrollWidth <= nav.clientWidth) continue;
      nav.scrollLeft += active.getBoundingClientRect().left - nav.getBoundingClientRect().left - (nav.clientWidth - active.offsetWidth) / 2;
    }
  }, []);
  return null;
}
