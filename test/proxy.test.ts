import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));
const { botAllowed, proxy } = await import("@/proxy");

describe("token del backup", () => {
  const req = (method: string, path: string, token?: string) =>
    new NextRequest(`https://saldi.test${path}`, { method, headers: token ? { authorization: `Bearer ${token}` } : {} });
  const T = "x".repeat(32);

  it("scarica il backup con il token giusto, e nient'altro", async () => {
    vi.stubEnv("BACKUP_TOKEN", T);
    vi.stubEnv("APP_PASSWORD", "p");
    expect((await proxy(req("GET", "/api/backup", T))).status).toBe(200);
    expect((await proxy(req("GET", "/api/backup", "y".repeat(32)))).status).toBe(401);
    expect((await proxy(req("POST", "/api/backup", T))).status).toBe(401);
    expect((await proxy(req("GET", "/api/cards", T))).status).toBe(401);
    // Login con passkey pubblico, gestione delle passkey no
    expect((await proxy(req("POST", "/api/passkey/login"))).status).toBe(200);
    expect((await proxy(req("POST", "/api/passkey"))).status).toBe(401);
    vi.unstubAllEnvs();
  });
});

describe("calendario delle scadenze", () => {
  it("si legge senza login, solo in GET; le impostazioni no", async () => {
    vi.stubEnv("APP_PASSWORD", "p");
    const go = (method: string, path: string) => proxy(new NextRequest(`https://saldi.test${path}`, { method })).then((r) => r.status);
    expect(await go("GET", "/api/calendar/abc_-1.ics")).toBe(200);
    expect(await go("POST", "/api/calendar/abc.ics")).toBe(401);
    expect(await go("GET", "/api/calendar/abc/altro")).toBe(401);
    expect(await go("POST", "/api/calendar-feed")).toBe(401);
    vi.unstubAllEnvs();
  });
});

describe("bot di sola lettura", () => {
  it("legge le pagine e le API in GET", () => {
    expect(botAllowed("GET", "/")).toBe(true);
    expect(botAllowed("GET", "/api/movements/export")).toBe(true);
    expect(botAllowed("HEAD", "/movimenti")).toBe(true);
  });
  it("non scrive né collega banche, ma può uscire", () => {
    expect(botAllowed("POST", "/api/balances")).toBe(false);
    expect(botAllowed("POST", "/budget")).toBe(false);
    expect(botAllowed("DELETE", "/api/cards")).toBe(false);
    expect(botAllowed("GET", "/api/eb/callback")).toBe(false);
    expect(botAllowed("GET", "/api/backup")).toBe(false);
    expect(botAllowed("POST", "/api/logout")).toBe(true);
  });
});
