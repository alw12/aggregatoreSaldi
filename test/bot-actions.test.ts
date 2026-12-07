import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Overview } from "@/lib/overview";
import type { Movement } from "@/lib/flows";

// Redis in memoria: basta quello che usano i salvataggi toccati dal bot
const db = new Map<string, unknown>();
const hash = (k: string) => (db.get(k) as Record<string, unknown> | undefined) ?? {};
const fake = {
  get: async (k: string) => db.get(k) ?? null,
  set: async (k: string, v: unknown, o?: { nx?: boolean }) => (o?.nx && db.has(k) ? null : (db.set(k, v), "OK")),
  del: async (...ks: string[]) => ks.filter((k) => db.delete(k)).length,
  hget: async (k: string, f: string) => hash(k)[f] ?? null,
  hgetall: async (k: string) => (Object.keys(hash(k)).length ? { ...hash(k) } : null),
  hset: async (k: string, v: Record<string, unknown>) => (db.set(k, { ...hash(k), ...v }), Object.keys(v).length),
  hdel: async (k: string, ...fs: string[]) => {
    const h = { ...hash(k) };
    for (const f of fs) delete h[f];
    db.set(k, h);
    return fs.length;
  },
};
vi.mock("@/lib/store", async (orig) => ({ ...(await orig<object>()), redis: () => fake }));

const { botAction } = await import("@/lib/bot-actions");
const { moveKey } = await import("@/lib/bot-commands");
const { listCredits } = await import("@/lib/credit-store");
const { getTrip } = await import("@/lib/trip-store");
const { loadTagStore } = await import("@/lib/tag-store");
const { listDeadlines } = await import("@/lib/deadline-store");

const today = "2026-12-07";
const mv = (id: string, date: string, amount: number, party: string): Movement => ({ id, date, amount, currency: "EUR", party, account: "BBVA, Conto", kind: amount >= 0 ? "in" : "out" });
const cena = mv("a1", today, -60, "Ristorante Da Mario");
const disney = mv("a2", today, -9.99, "Disney Plus");
const o = { moves: [cena, disney], debts: [], catRules: {} } as unknown as Overview;
const data = (r: { buttons: { data?: string }[][] } | null) => (r?.buttons.flat() ?? []).flatMap((b) => (b.data ? [b.data] : []));

beforeEach(() => db.clear());

describe("azioni del bot", () => {
  it("non gestisce quello che non è suo", async () => {
    expect(await botAction("/oggi", o, today)).toBeNull();
    expect(await botAction("esselunga", o, today)).toBeNull();
  });

  it("🏷 etichetta: menu, poi /etichetta scritta va sull'ultima spesa toccata", async () => {
    const menu = await botAction(`tm:${moveKey(cena.id)}`, o, today);
    expect(menu?.text).toContain("Etichetta per");
    const r = await botAction("/etichetta Compleanno Anna", o, today);
    expect(r?.text).toContain("Compleanno Anna");
    expect(Object.values(await loadTagStore()).flatMap((e) => e.tags)).toEqual(["Compleanno Anna"]);
    // Ora la si propone tra le recenti, e si applica col pulsante
    const again = await botAction(`tm:${moveKey(disney.id)}`, o, today);
    const btn = data(again).find((d) => d.startsWith("ta:"));
    expect(btn).toBe(`ta:${moveKey(disney.id)}:${moveKey("Compleanno Anna")}`);
    await botAction(btn!, o, today);
    expect(Object.keys(await loadTagStore())).toHaveLength(2);
  });

  it("📂 categoria: si sceglie e diventa la regola della controparte", async () => {
    const menu = await botAction(`cm:${moveKey(cena.id)}`, o, today);
    expect(data(menu)).toContain(`cs:${moveKey(cena.id)}:spesa`);
    const r = await botAction(`cs:${moveKey(cena.id)}:spesa`, o, today);
    expect(r?.text).toContain("ora è in <b>Spesa</b>");
  });

  it("💸 anticipata: col pulsante e poi il nome, o tutto in un comando", async () => {
    await botAction(`ca:${moveKey(cena.id)}`, o, today);
    await botAction("/anticipo Marco Bianchi 30", o, today);
    await botAction("/anticipo Giulia 12,50", o, today);
    const cs = await listCredits();
    expect(cs.map((c) => [c.person, c.amount, c.moveId])).toEqual(expect.arrayContaining([["Marco Bianchi", 30, cena.id], ["Giulia", 12.5, cena.id]]));
    expect((await botAction("/daricevere", o, today))?.text).toContain("Marco Bianchi");
    // Senza una spesa scelta serve l'importo
    db.clear();
    expect((await botAction("/anticipo Paolo", o, today))?.text).toContain("nome e importo");
    await botAction("/anticipo Paolo 15", o, today);
    expect((await listCredits()).map((c) => [c.person, c.amount, c.moveId, c.date])).toEqual([["Paolo", 15, null, today]]);
  });

  it("🧳 viaggio: parte, etichetta le spese di oggi e si chiude", async () => {
    const r = await botAction("/viaggio Lisbona 2026", o, today);
    expect(r?.text).toContain("Buon viaggio");
    expect((await getTrip())?.name).toBe("Lisbona 2026");
    expect(Object.values(await loadTagStore()).filter((e) => e.tags.includes("Lisbona 2026"))).toHaveLength(2);
    const end = await botAction("/viaggio fine", o, today);
    expect(end?.text).toContain("finito");
    expect((await getTrip())?.until).toBe(today);
  });

  it("⏰ prova gratuita: una scadenza sola al rinnovo", async () => {
    await botAction(`pr:${moveKey(disney.id)}`, o, today);
    const r = await botAction(`pr:${moveKey(disney.id)}`, o, today);
    expect(r?.text).toContain("Disney Plus");
    const ds = await listDeadlines();
    expect(ds).toHaveLength(1);
    expect(ds[0]).toMatchObject({ name: "Disdici Disney Plus", date: "2027-01-07", remindDays: 2 });
  });
});
