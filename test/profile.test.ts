import { describe, expect, it } from "vitest";
import { cleanProfile, fullName, initials, parsePhotoDataUrl, PHOTO_MAX_BYTES } from "@/lib/profile";

const jpeg = (n: number) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(n)]).toString("base64");

describe("profilo", () => {
  it("pulisce i campi: spazi, caratteri di controllo, lunghezza", () => {
    const p = cleanProfile({ firstName: "  Mario\n", lastName: "Rossi\t  Bianchi", job: "x".repeat(300) }, null, new Date("2026-12-20T10:00:00Z"));
    expect(p).toEqual({ firstName: "Mario", lastName: "Rossi Bianchi", job: "x".repeat(100), photoAt: null, updatedAt: "2026-12-20T10:00:00.000Z" });
    expect(cleanProfile({}, "2026-01-01T00:00:00.000Z")).toMatchObject({ firstName: "", lastName: "", job: "", photoAt: "2026-01-01T00:00:00.000Z" });
  });

  it("iniziali e nome per l'avatar", () => {
    expect(initials({ firstName: "mario", lastName: "rossi" })).toBe("MR");
    expect(initials({ firstName: "Élodie", lastName: "" })).toBe("É");
    expect(initials(null)).toBe("");
    expect(fullName({ firstName: "Mario", lastName: "" })).toBe("Mario");
  });

  it("accetta solo foto JPEG vere e non troppo grandi", () => {
    expect(parsePhotoDataUrl(`data:image/jpeg;base64,${jpeg(1000)}`)).toEqual({ ok: true, data: jpeg(1000) });
    expect(parsePhotoDataUrl(`data:image/png;base64,${jpeg(10)}`).ok).toBe(false);
    expect(parsePhotoDataUrl(`data:image/jpeg;base64,${Buffer.from("<svg onload=alert(1)>").toString("base64")}`).ok).toBe(false);
    expect(parsePhotoDataUrl(`data:image/jpeg;base64,${jpeg(PHOTO_MAX_BYTES)}`)).toMatchObject({ ok: false, error: "Foto troppo grande" });
    expect(parsePhotoDataUrl("").ok).toBe(false);
  });
});
