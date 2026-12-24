import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";

/** Esegue public/sw.js con un browser finto: rete da decidere caso per caso, cache in memoria. */
function boot(fetchImpl: (req: unknown) => Promise<unknown>) {
  const handlers: Record<string, (e: unknown) => void> = {};
  const stores = new Map<string, Map<string, string>>([["saldi-offline-v0", new Map()]]);
  const caches = {
    open: async (name: string) => {
      const m = stores.get(name) ?? new Map<string, string>();
      stores.set(name, m);
      return { addAll: async (reqs: { url: string }[]) => reqs.forEach((r) => m.set(r.url, `cache:${r.url}`)) };
    },
    keys: async () => [...stores.keys()],
    delete: async (k: string) => stores.delete(k),
    match: async (url: string) => [...stores.values()].map((m) => m.get(url)).find(Boolean),
  };
  const fetch = vi.fn(fetchImpl);
  class Request {
    constructor(public url: string) {}
  }
  const self = {
    addEventListener: (t: string, h: (e: unknown) => void) => (handlers[t] = h),
    skipWaiting: async () => {},
    clients: { claim: async () => {} },
    location: { origin: "https://saldi.test" },
  };
  runInNewContext(readFileSync("public/sw.js", "utf8"), { self, caches, fetch, Request, Response: { error: () => "error" }, URL });
  const life = async (type: string) => {
    const waits: Promise<unknown>[] = [];
    handlers[type]({ waitUntil: (p: Promise<unknown>) => waits.push(p) });
    await Promise.all(waits);
  };
  /** La risposta del service worker, o undefined se lascia fare al browser. */
  const go = async (path: string, mode = "navigate", method = "GET") => {
    let answer: unknown;
    handlers.fetch({ request: { url: `https://saldi.test${path}`, mode, method }, respondWith: (p: unknown) => (answer = p) });
    return answer;
  };
  return { life, go, stores, fetch };
}

const offline = async () => {
  throw new TypeError("Failed to fetch");
};

describe("service worker", () => {
  it("senza rete una pagina diventa «Sei offline»", async () => {
    const sw = boot(offline);
    await sw.life("install");
    await sw.life("activate");
    expect(await sw.go("/movimenti")).toBe("cache:/offline/index.html");
    expect(await sw.go("/offline/geist.woff2", "cors")).toBe("cache:/offline/geist.woff2");
  });
  it("con la rete risponde sempre il server, e non salva niente", async () => {
    const sw = boot(async () => "dal server");
    await sw.life("install");
    await sw.life("activate");
    expect(await sw.go("/")).toBe("dal server");
    // In cache solo la schermata offline, mai pagine o dati; le versioni vecchie se ne vanno
    expect([...sw.stores.values()].flatMap((m) => [...m.keys()])).toEqual(["/offline/index.html", "/offline/geist.woff2"]);
  });
  it("non tocca API, dati e invii", async () => {
    const sw = boot(offline);
    expect(await sw.go("/api/balances", "cors")).toBeUndefined();
    expect(await sw.go("/api/login", "navigate", "POST")).toBeUndefined();
    expect(sw.fetch).not.toHaveBeenCalled();
  });
});
