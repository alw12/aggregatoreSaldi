import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import nextConfig from "../next.config";

const page = (path: string) => join(__dirname, "..", "app", path.split(/[?#]/)[0], "page.tsx");

describe("vecchi indirizzi", () => {
  it("le pagine unite portano alla scheda giusta", async () => {
    const list = await nextConfig.redirects!();
    const to = Object.fromEntries(list.map((r) => [r.source, r.destination]));
    expect(to).toMatchObject({
      "/salute": "/andamento",
      "/report": "/bilancio",
      "/anno": "/bilancio/anno",
      "/budget": "/bilancio/budget",
      "/risparmi": "/bilancio/anno#risparmi",
      "/abbonamenti": "/ricorrenti",
      "/costo-conti": "/ricorrenti#costi",
      "/investimenti": "/portfolio",
      "/spese-carte": "/carte",
      "/etichette": "/categorie/etichette",
    });
  });
  it("ogni destinazione esiste e nessuna rimanda a un altro rinvio", async () => {
    const list = await nextConfig.redirects!();
    const sources = new Set(list.map((r) => r.source));
    for (const r of list.filter((x) => x.destination.startsWith("/"))) {
      const path = r.destination.split(/[?#]/)[0];
      expect(existsSync(page(path)), r.destination).toBe(true);
      expect(sources.has(path), r.source).toBe(false);
      if (!r.source.includes(":")) expect(existsSync(page(r.source)), `${r.source} ha ancora una pagina`).toBe(false);
    }
  });
});
