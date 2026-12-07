import { describe, expect, it } from "vitest";
import { NAV, locate } from "@/app/nav-items";

describe("menu", () => {
  it("ogni pagina sta in un solo gruppo", () => {
    const hrefs = NAV.flatMap((g) => g.items.map((i) => i.href));
    expect(new Set(hrefs).size).toBe(hrefs.length);
  });

  it("trova gruppo e voce della pagina aperta", () => {
    expect(locate("/").group.key).toBe("riepilogo");
    expect(locate("/").item?.label).toBe("Panoramica");
    expect(locate("/portfolio")).toMatchObject({ group: { key: "patrimonio" }, item: { label: "Portafoglio" } });
    expect(locate("/bonifici").group.key).toBe("strumenti");
    expect(locate("/pensione").group.key).toBe("futuro");
    expect(locate("/obiettivi").group.key).toBe("futuro");
    expect(locate("/730").group.key).toBe("spese");
    expect(locate("/report")).toMatchObject({ group: { key: "spese" }, item: { label: "Report" } });
    expect(locate("/andamento")).toMatchObject({ group: { key: "riepilogo" }, item: { label: "Andamento" } });
  });

  it("le pagine senza voce accendono quella da cui ci si arriva", () => {
    expect(locate("/categorie").item?.href).toBe("/movimenti");
    expect(locate("/banca/abc").item?.href).toBe("/");
    expect(locate("/sconosciuta")).toMatchObject({ group: { key: "riepilogo" }, item: null });
  });
});
