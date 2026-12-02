import { describe, expect, it } from "vitest";
import { bearerError, bearerMatches, checkBearer } from "@/lib/token";

const SECRET = "a".repeat(20) + "B".repeat(20);

describe("token Bearer", () => {
  it("accetta il token giusto", async () => {
    expect(await checkBearer(`Bearer ${SECRET}`, SECRET)).toBe("ok");
    expect(await bearerMatches(`Bearer ${SECRET}`, SECRET)).toBe(true);
  });

  it("ignora spazi e a capo copiati con il token, nell'header e nel segreto", async () => {
    expect(await checkBearer(`Bearer ${SECRET}\n`, SECRET)).toBe("ok");
    expect(await checkBearer(`Bearer  ${SECRET} `, `${SECRET}\n`)).toBe("ok");
    expect(await checkBearer(`bearer ${SECRET}`, SECRET)).toBe("ok");
  });

  it("distingue segreto non impostato, header mancante e token sbagliato", async () => {
    expect(await checkBearer(`Bearer ${SECRET}`, undefined)).toBe("not-configured");
    expect(await checkBearer(`Bearer short`, "short")).toBe("not-configured");
    expect(await checkBearer(null, SECRET)).toBe("missing");
    expect(await checkBearer(SECRET, SECRET)).toBe("missing");
    expect(await checkBearer(`Bearer ${SECRET}x`, SECRET)).toBe("invalid");
  });

  it("i messaggi non contengono mai il segreto", () => {
    for (const c of ["not-configured", "missing", "invalid"] as const) {
      expect(bearerError(c, "SYNC_TOKEN").error).not.toContain(SECRET);
    }
    expect(bearerError("not-configured", "SYNC_TOKEN").status).toBe(503);
    expect(bearerError("invalid", "SYNC_TOKEN").status).toBe(401);
  });
});
