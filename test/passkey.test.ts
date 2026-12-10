import { describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

vi.mock("server-only", () => ({}));
const mem = new Map<string, unknown>();
const hashes = new Map<string, Record<string, unknown>>();
vi.mock("@/lib/store", () => ({
  redis: () => ({
    set: async (k: string, v: unknown) => void mem.set(k, v),
    getdel: async (k: string) => {
      const v = mem.get(k) ?? null;
      mem.delete(k);
      return v;
    },
    hget: async (k: string, f: string) => hashes.get(k)?.[f] ?? null,
    hgetall: async (k: string) => hashes.get(k) ?? null,
  }),
}));
const { authenticationOptions, verifyAuthentication } = await import("@/lib/passkey");

const req = (cookie?: string) => new NextRequest("https://saldi.test/api/passkey/login", { method: "POST", headers: cookie ? { cookie } : {} });
const fake = (id: string) => ({ id, rawId: id, type: "public-key", response: { clientDataJSON: "", authenticatorData: "", signature: "" }, clientExtensionResults: {} }) as never;

describe("passkey", () => {
  it("la sfida vale per il dominio della richiesta e una volta sola", async () => {
    const res = NextResponse.json({});
    const options = await authenticationOptions(req(), res);
    expect(options.rpId).toBe("saldi.test");
    expect(options.allowCredentials ?? []).toEqual([]);
    const cookie = res.cookies.get("saldi_pk_ch")!;
    expect(cookie.httpOnly).toBe(true);
    // Credenziale sconosciuta: rifiutata, e la sfida è consumata
    expect(await verifyAuthentication(req(`saldi_pk_ch=${cookie.value}`), fake("nope"))).toBe(false);
    expect(mem.size).toBe(0);
  });
  it("senza sfida o con un cookie inventato non verifica niente", async () => {
    hashes.set("saldi:passkeys", { k: { id: "k", publicKey: "AA", counter: 0, name: "x", createdAt: "", lastUsedAt: null } });
    expect(await verifyAuthentication(req(), fake("k"))).toBe(false);
    expect(await verifyAuthentication(req("saldi_pk_ch=../../x"), fake("k"))).toBe(false);
  });
});
