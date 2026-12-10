import { describe, expect, it } from "vitest";
import { botAllowed } from "@/proxy";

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
