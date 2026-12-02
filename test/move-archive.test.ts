import { describe, expect, it } from "vitest";
import { byYear, mergeArchive, yearsBetween } from "@/lib/move-archive";
import type { Movement } from "@/lib/flows";

const mv = (id: string, date: string, amount = -10, pending = false): Movement => ({
  id,
  date,
  amount,
  currency: "EUR",
  party: "Negozio",
  account: "Banca, Conto",
  kind: "out",
  ...(pending ? { info: { pending: true } } : {}),
});

describe("mergeArchive", () => {
  it("tiene i movimenti archiviati prima della finestra della banca e quelli nuovi dopo", () => {
    const archived = [mv("a", "2026-06-10"), mv("b", "2026-08-05", -20)];
    const fresh = [mv("b", "2026-08-05", -25), mv("c", "2026-11-30")];
    const out = mergeArchive(fresh, archived, "2026-08-04");
    expect(out.map((m) => m.id)).toEqual(["c", "b", "a"]);
    // Nella finestra vale la versione della banca
    expect(out.find((m) => m.id === "b")!.amount).toBe(-25);
  });

  it("nella finestra un movimento sparito dalla banca non torna dall'archivio", () => {
    const out = mergeArchive([mv("c", "2026-11-30")], [mv("x", "2026-10-01")], "2026-08-04");
    expect(out.map((m) => m.id)).toEqual(["c"]);
  });

  it("scarta i movimenti in attesa rimasti nell'archivio fuori dalla finestra", () => {
    const out = mergeArchive([mv("c", "2026-11-30")], [mv("p", "2026-07-01", -5, true), mv("ok", "2026-07-02")], "2026-08-04");
    expect(out.map((m) => m.id)).toEqual(["c", "ok"]);
  });

  it("se la banca dà movimenti prima di `from` il confine si sposta indietro, senza doppioni", () => {
    const out = mergeArchive([mv("early", "2026-08-01"), mv("c", "2026-11-30")], [mv("dup", "2026-08-02"), mv("old", "2026-07-31")], "2026-08-04");
    expect(out.map((m) => m.id)).toEqual(["c", "early", "old"]);
  });

  it("stesso id nell'archivio e nella lettura: conta una volta", () => {
    const out = mergeArchive([mv("same", "2026-08-10")], [mv("same", "2026-08-01")], "2026-08-04");
    expect(out.map((m) => m.id)).toEqual(["same"]);
  });
});

describe("yearsBetween / byYear", () => {
  it("anni compresi tra due date", () => {
    expect(yearsBetween("2025-10-28", "2026-12-02")).toEqual(["2025", "2026"]);
    expect(yearsBetween("2026-01-01", "2026-12-02")).toEqual(["2026"]);
  });

  it("divide per anno", () => {
    const parts = byYear([mv("a", "2025-12-31"), mv("b", "2026-01-01"), mv("c", "2026-02-01")]);
    expect([...parts.keys()]).toEqual(["2025", "2026"]);
    expect(parts.get("2026")!.map((m) => m.id)).toEqual(["b", "c"]);
  });
});
