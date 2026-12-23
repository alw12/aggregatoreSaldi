import { describe, expect, it } from "vitest";
import { fold, toIcs } from "@/lib/ics";

describe("calendario", () => {
  it("eventi di un giorno intero, testo protetto, righe con a capo CRLF", () => {
    const s = toIcs([{ uid: "m:1", date: "2026-12-31", title: "Bollo; auto, 210 €", note: "a\nb" }], new Date("2026-12-23T10:00:00.123Z"));
    expect(s).toContain("DTSTAMP:20261223T100000Z\r\n");
    expect(s).toContain("DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270101\r\n");
    expect(s).toContain("SUMMARY:Bollo\\; auto\\, 210 €\r\n");
    expect(s).toContain("DESCRIPTION:a\\nb");
    expect(s.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/);
  });
  it("piega le righe entro 75 byte senza spezzare gli accenti", () => {
    const long = "SUMMARY:" + "è€a".repeat(60);
    const parts = fold(long).split("\r\n");
    expect(parts.every((p) => Buffer.byteLength(p) <= 75)).toBe(true);
    expect(parts.map((p, i) => (i ? p.slice(1) : p)).join("")).toBe(long);
  });
});
