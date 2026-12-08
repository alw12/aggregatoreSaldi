import { describe, expect, it } from "vitest";
import { HUBS, NAV, hubOf, locate } from "@/app/nav-items";

describe("menu", () => {
  it("ogni pagina sta in un solo gruppo", () => {
    const hrefs = NAV.flatMap((g) => g.items.map((i) => i.href));
    expect(new Set(hrefs).size).toBe(hrefs.length);
  });

  it("trova gruppo e voce della pagina aperta", () => {
    expect(locate("/").group.key).toBe("riepilogo");
    expect(locate("/").item?.label).toBe("Panoramica");
    expect(locate("/investimenti")).toMatchObject({ group: { key: "patrimonio" }, item: { label: "Investimenti" } });
    expect(locate("/pensione").group.key).toBe("futuro");
    expect(locate("/obiettivi").group.key).toBe("futuro");
    expect(locate("/730").group.key).toBe("strumenti");
    expect(locate("/auto").group.key).toBe("strumenti");
    expect(locate("/report")).toMatchObject({ group: { key: "spese" }, item: { label: "Report" } });
    expect(locate("/andamento")).toMatchObject({ group: { key: "riepilogo" }, item: { label: "Andamento" } });
  });

  it("le pagine senza voce accendono quella da cui ci si arriva", () => {
    expect(locate("/categorie").item?.href).toBe("/movimenti");
    expect(locate("/banca/abc").item?.href).toBe("/");
    expect(locate("/sconosciuta")).toMatchObject({ group: { key: "riepilogo" }, item: null });
  });

  it("le pagine affini accendono la voce del loro gruppo e hanno le schede", () => {
    expect(locate("/portfolio")).toMatchObject({ group: { key: "patrimonio" }, item: { href: "/investimenti" } });
    expect(locate("/buoni").item?.href).toBe("/investimenti");
    expect(locate("/carte").item?.href).toBe("/debiti");
    expect(locate("/connect").item?.href).toBe("/conti");
    expect(locate("/abbonamenti")).toMatchObject({ group: { key: "spese" }, item: { href: "/scadenze" } });
    expect(hubOf("/buoni")?.map((i) => i.href)).toEqual(["/investimenti", "/portfolio", "/buoni"]);
    expect(hubOf("/movimenti")).toBeNull();
  });

  it("ogni scheda è raggiungibile: la prima pagina di ogni gruppo di schede è nel menu, le altre no", () => {
    const hrefs = new Set(NAV.flatMap((g) => g.items.map((i) => i.href)));
    for (const hub of HUBS) {
      expect(hrefs.has(hub[0].href)).toBe(true);
      for (const i of hub.slice(1)) expect(hrefs.has(i.href)).toBe(false);
    }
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
