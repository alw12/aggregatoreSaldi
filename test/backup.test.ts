import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { parseBackup } = await import("@/lib/backup");

const file = (data: unknown) => JSON.stringify({ exportedAt: "2026-12-10T00:00:00Z", data });

describe("ripristino del backup", () => {
  it("accetta un backup valido con tutti i tipi", () => {
    const b = parseBackup(
      file({
        "saldi:sessions": { type: "hash", value: { s: { sessionId: "s" } } },
        "saldi:cron:last": { type: "string", value: { at: "x" } },
        "saldi:tx:a": { type: "string", value: [], ttl: 3600 },
        "saldi:l": { type: "list", value: [1, 2] },
        "saldi:z": { type: "zset", value: ["a", 1] },
      }),
    );
    expect(Object.keys(b.data)).toHaveLength(5);
  });
  it("rifiuta file che non sono backup di Saldi", () => {
    expect(() => parseBackup("non json")).toThrow("JSON");
    expect(() => parseBackup(JSON.stringify({ foo: 1 }))).toThrow("backup di Saldi");
    expect(() => parseBackup(file({ "altro:x": { type: "string", value: 1 } }))).toThrow("non di Saldi");
    expect(() => parseBackup(file({ "saldi:x": { type: "stream", value: 1 } }))).toThrow("Tipo");
    expect(() => parseBackup(file({ "saldi:x": { type: "hash", value: [] } }))).toThrow("Valore");
    expect(() => parseBackup(file({ "saldi:x": { type: "zset", value: ["a"] } }))).toThrow("Valore");
    expect(() => parseBackup(file({ "saldi:x": { type: "string", value: 1, ttl: -1 } }))).toThrow("Scadenza");
  });
});

const { backupDue, backupToGitHub } = await import("@/lib/backup");

describe("backup automatico su GitHub", () => {
  it("serve ogni 7 giorni", () => {
    expect(backupDue(null, "2026-12-10")).toBe(true);
    expect(backupDue("2026-12-04", "2026-12-10")).toBe(false);
    expect(backupDue("2026-12-03", "2026-12-10")).toBe(true);
  });

  it("aggiorna il file con lo sha precedente e segna la data", async () => {
    vi.stubEnv("BACKUP_GITHUB_REPO", "me/backup");
    vi.stubEnv("BACKUP_GITHUB_TOKEN", "t");
    const store = new Map<string, unknown>([["saldi:cron:last", { at: "x" }]]);
    const r = {
      get: async (k: string) => store.get(k) ?? null,
      set: async (k: string, v: unknown) => void store.set(k, v),
      scan: async () => ["0", [...store.keys()]],
      type: async () => "string",
      ttl: async () => -1,
    };
    const calls: { method: string; body?: string }[] = [];
    vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) => {
      calls.push({ method: init?.method ?? "GET", body: init?.body as string });
      return init?.method === "PUT" ? new Response("{}") : Response.json({ sha: "abc" });
    });
    expect(await backupToGitHub(r as never, "2026-12-10")).toBe("2026-12-10");
    const put = JSON.parse(calls[1].body!);
    expect(put.sha).toBe("abc");
    expect(JSON.parse(Buffer.from(put.content, "base64").toString()).data["saldi:cron:last"].value).toEqual({ at: "x" });
    expect(store.get("saldi:backup:last")).toBe("2026-12-10");
    // Il giorno dopo non rifà niente
    expect(await backupToGitHub(r as never, "2026-12-11")).toBeNull();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });
});
