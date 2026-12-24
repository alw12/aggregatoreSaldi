import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { HUBS, NAV } from "@/app/nav-items";
import { searchPages } from "@/lib/page-search";

const first = (q: string) => searchPages(q)[0]?.href;

describe("cerca una pagina", () => {
  it("conosce tutte le pagine dell'app", () => {
    const known = searchPages("").map((p) => p.href);
    expect(new Set(known).size).toBe(known.length);
    // Senza quelle con un indirizzo variabile e quelle fuori dal menu (login, consenso OAuth)
    const pages = (readdirSync("app", { recursive: true }) as string[])
      .filter((f) => /(^|[\\/])page\.tsx$/.test(f) && !f.includes("[") && !/^(login|oauth)/.test(f))
      .map((f) => "/" + f.replace(/\\/g, "/").replace(/\/?page\.tsx$/, ""));
    expect([...known].sort()).toEqual(pages.sort());
    for (const i of [...NAV.flatMap((g) => g.items), ...HUBS.flat()]) expect(known).toContain(i.href);
  });
  it("trova per nome, per inizio di parola e senza accenti", () => {
    expect(first("previsione")).toBe("/previsione");
    expect(first("Avv")).toBe("/avvisi");
    expect(first("liquidità")).toBe("/previsione");
    expect(first("buoni pasto")).toBe("/buoni-pasto");
    expect(first("conti")).toBe("/conti");
    expect(first("730")).toBe("/730");
  });
  it("trova per quello che ci si fa", () => {
    expect(first("notifiche")).toBe("/avvisi");
    expect(first("face id")).toBe("/accesso");
    expect(first("busta paga")).toBe("/stipendio");
    expect(first("mutuo")).toBe("/debiti");
    expect(first("benzina")).toBe("/auto");
  });
  it("perdona un errore di battitura, ma non inventa", () => {
    expect(first("abonamenti")).toBe("/abbonamenti");
    expect(searchPages("esselunga")).toEqual([]);
    expect(searchPages("budget xyz")).toEqual([]);
  });
});
