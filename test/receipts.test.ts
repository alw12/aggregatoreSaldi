import { describe, expect, it } from "vitest";
import { deadlineIds, newReceipt, receiptDeadlines, receiptsByMove } from "@/lib/receipts";
import type { Movement } from "@/lib/flows";

const m: Movement = { id: "u:1", date: "2026-12-20", amount: -899, currency: "EUR", party: "MEDIAWORLD", account: "A", kind: "out" };
const r = newReceipt("r1", m, { what: "Televisore", photo: true, warrantyMonths: 24, returnDays: 14 }, "x");

describe("scontrini", () => {
  it("calcola reso e garanzia dalla data della spesa e li mette in scadenza", () => {
    expect(r).toMatchObject({ amount: 899, warrantyUntil: "2028-12-20", returnUntil: "2027-01-03" });
    const d = receiptDeadlines(r, "2026-12-23");
    expect(d.map((x) => [x.id, x.date, x.remindDays])).toEqual([["sc-r1-reso", "2027-01-03", 3], ["sc-r1-garanzia", "2028-12-20", 30]]);
    expect(d.map((x) => x.id)).toEqual(deadlineIds("r1"));
    expect(receiptDeadlines(r, "2027-02-01")).toHaveLength(1);
  });
  it("ritrova la spesa se la banca le cambia id", () => {
    expect(receiptsByMove([{ ...m, id: "u:9", date: "2026-12-22" }], [r]).get("u:9")?.id).toBe("r1");
    expect(receiptsByMove([{ ...m, id: "u:9", amount: -5 }], [r]).size).toBe(0);
  });
});
