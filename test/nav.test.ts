import { describe, expect, it } from "vitest";
import { HUBS, NAV, hubOf, hubTabOf, locate } from "@/app/nav-items";

describe("menu", () => {
  it("ogni pagina sta in un solo gruppo", () => {
    const hrefs = NAV.flatMap((g) => g.items.map((i) => i.href));
    expect(new Set(hrefs).size).toBe(hrefs.length);
  });

  it("trova gruppo e voce della pagina aperta", () => {
    expect(locate("/").group.key).toBe("riepilogo");
    expect(locate("/").item?.label).toBe("Panoramica");
    expect(locate("/portfolio")).toMatchObject({ group: { key: "patrimonio" }, item: { label: "Portafoglio" } });
    expect(locate("/pensione").group.key).toBe("futuro");
    expect(locate("/obiettivi").group.key).toBe("futuro");
    expect(locate("/730")).toMatchObject({ group: { key: "futuro" }, item: { href: "/stipendio" } });
    expect(locate("/auto")).toMatchObject({ group: { key: "patrimonio" }, item: { href: "/beni" } });
    expect(locate("/backup").group.key).toBe("impostazioni");
    expect(locate("/bilancio")).toMatchObject({ group: { key: "spese" }, item: { label: "Bilancio" } });
    expect(locate("/ricorrenti")).toMatchObject({ group: { key: "spese" }, item: { label: "Ricorrenti" } });
    expect(locate("/andamento")).toMatchObject({ group: { key: "riepilogo" }, item: { label: "Andamento" } });
  });

  it("le pagine senza voce accendono quella da cui ci si arriva", () => {
    expect(locate("/banca/abc").item?.href).toBe("/");
    expect(locate("/sconosciuta")).toMatchObject({ group: { key: "riepilogo" }, item: null });
  });

  it("le pagine affini accendono la voce del loro gruppo e hanno le schede", () => {
    expect(locate("/buoni").item?.href).toBe("/portfolio");
    expect(locate("/carte").item?.href).toBe("/debiti");
    expect(locate("/connect").item?.href).toBe("/conti");
    expect(locate("/scadenze")).toMatchObject({ group: { key: "riepilogo" }, item: { href: "/previsione" } });
    expect(locate("/categorie")).toMatchObject({ group: { key: "spese" }, item: { href: "/movimenti" } });
    expect(locate("/categorie/etichette").item?.href).toBe("/movimenti");
    expect(locate("/bilancio/anno").item?.href).toBe("/bilancio");
    expect(locate("/carte/1234").item?.href).toBe("/debiti");
    expect(locate("/buoni-pasto").item?.href).toBe("/stipendio");
    expect(locate("/crediti")).toMatchObject({ group: { key: "spese" }, item: { label: "Da ricevere" } });
    expect(hubOf("/buoni")?.map((i) => i.href)).toEqual(["/portfolio", "/buoni"]);
    expect(hubOf("/movimenti")?.map((i) => i.href)).toEqual(["/movimenti", "/categorie"]);
    expect(hubOf("/bilancio/budget")?.map((i) => i.href)).toEqual(["/bilancio", "/bilancio/anno", "/bilancio/budget"]);
    expect(hubOf("/ricorrenti")).toBeNull();
  });

  it("la scheda accesa è quella della pagina esatta, o quella da cui si apre", () => {
    const tab = (p: string) => hubTabOf(hubOf(p)!, p);
    expect([tab("/bilancio"), tab("/bilancio/anno"), tab("/bilancio/budget")]).toEqual([0, 1, 2]);
    expect(tab("/carte/1234")).toBe(1);
    expect(tab("/categorie/etichette")).toBe(1);
  });

  it("ogni scheda è raggiungibile: la prima pagina di ogni gruppo di schede è nel menu, le altre no", () => {
    const hrefs = new Set(NAV.flatMap((g) => g.items.map((i) => i.href)));
    for (const hub of HUBS) {
      expect(hrefs.has(hub[0].href)).toBe(true);
      for (const i of hub.slice(1)) expect(hrefs.has(i.href)).toBe(false);
    }
  });
});

describe("ogni pagina ha un posto nel menu", () => {
  it("tutte le pagine dell'app (tranne accesso e OAuth) accendono una voce", async () => {
    const { readdirSync, existsSync } = await import("node:fs");
    const { join } = await import("node:path");
    const app = join(__dirname, "..", "app");
    const pages = readdirSync(app, { withFileTypes: true })
      .filter((d) => d.isDirectory() && existsSync(join(app, d.name, "page.tsx")))
      .map((d) => `/${d.name}`)
      .filter((p) => !["/login"].includes(p));
    for (const p of pages) expect(locate(p).item, p).not.toBeNull();
  });
  it("al massimo cinque voci per gruppo: stanno in una riga sul telefono", () => {
    for (const g of NAV) expect(g.items.length).toBeLessThanOrEqual(5);
  });
});

describe("direzione tra le pagine", () => {
  it("avanti verso destra, indietro verso sinistra, niente sulla stessa voce", async () => {
    const { navDirection } = await import("../app/nav-items");
    expect(navDirection(0, 2)).toEqual(["nav-forward"]);
    expect(navDirection(3, 1)).toEqual(["nav-back"]);
    expect(navDirection(1, 1)).toBeUndefined();
    expect(navDirection(-1, 1)).toBeUndefined();
  });
});
