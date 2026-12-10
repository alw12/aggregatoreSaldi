import { describe, expect, it, vi } from "vitest";
import { computeAlerts } from "@/lib/alerts";
import type { Overview } from "@/lib/overview";

const base = (p: Partial<Overview>): Overview =>
  ({
    banks: [], manual: [], holdings: [], portfolioError: null, bonds: [], cards: [], debts: [], beni: [], pensionFunds: [], publicPension: null, history: [], failed: 0,
    accountsCount: 0, oldestFetch: null, otherCurrencies: [], isEmpty: false, today: null, days: [],
    totals: { cash: 500, holdings: 0, holdingsCost: null, holdingsGain: null, bonds: 0, invested: 0, beni: 0, cards: 0, debts: 0, net: 500, netWithBeni: 500, pension: 0, pensionContributed: null, pensionGain: null },
    ...p,
  }) as Overview;

describe("avvisi", () => {
  it("consenso in scadenza, carta oltre l'80%, addebito senza liquidità, debito in scadenza", () => {
    const alerts = computeAlerts(
      base({
        banks: [{ sessionId: "s", bank: "BBVA", country: "IT", validUntil: "", daysLeft: 5, expired: false, fetchedAt: null, accounts: [] }],
        cards: [{ id: "c", name: "Amex", last4: null, balance: 900, limit: 1000, chargeDay: 20, updatedAt: "", available: 100, nextCharge: "2026-10-20" }],
        debts: [{ id: "d", name: "Marco", amount: 50, dueDate: "2026-10-22", note: null, updatedAt: "" }],
      }),
      "2026-10-18",
    );
    const keys = alerts.map((a) => a.key);
    expect(keys).toContain("consent:s:14");
    expect(keys).toContain("card:c:2026-10-20");
    expect(keys).toContain("charge:c:2026-10-20");
    expect(keys).toContain("debt:d:2026-10-22");
    // Gli errori (liquidità che non basta) vengono prima
    expect(alerts[0].level).toBe("error");
    expect(alerts.find((a) => a.key.startsWith("charge"))!.text).toContain("la liquidità non basta");
  });
  it("budget di categoria: avviso all'80% e quando si supera", () => {
    const mv = (date: string, amount: number, party: string) => ({ id: date + party, date, amount, currency: "EUR", party, account: "B, C", kind: "out" as const });
    const alerts = computeAlerts(
      base({
        moves: [mv("2026-10-03", -170, "Conad"), mv("2026-10-05", -90, "Pizzeria Da Mario")],
        budget: { goal: null, limits: { spesa: 200, ristoranti: 80 } },
      }),
      "2026-10-18",
    );
    expect(alerts.map((a) => a.key)).toEqual(["budget:ristoranti:2026-10:100", "budget:spesa:2026-10:80"]);
    expect(alerts[0].text).toContain("oltre il budget di ottobre");
  });
  it("cose strane tra le spese recenti diventano avvisi", () => {
    const mv = (id: string, date: string, amount: number, party: string) => ({ id, date, amount, currency: "EUR", party, account: "B, C", kind: "out" as const });
    const alerts = computeAlerts(base({ moves: [mv("0", "2026-08-18", -5, "Conad"), mv("1", "2026-10-16", -59.9, "Zalando"), mv("2", "2026-10-17", -59.9, "Zalando")] }), "2026-10-18");
    expect(alerts.map((a) => [a.key, a.href])).toEqual([["odd:doppio:2", "/categorie?p=Zalando"]]);
  });
  it("tutto in ordine: nessun avviso", () => {
    expect(computeAlerts(base({}), "2026-10-18")).toEqual([]);
  });
});

describe("saldi fermi", () => {
  const bank = (fetchedAt: string | null, expired = false) => ({ sessionId: "s", bank: "BBVA", country: "IT", validUntil: "", daysLeft: 90, expired, fetchedAt, accounts: [] });
  it("avvisa dopo 2 giorni senza lettura, non prima e non per i consensi scaduti", () => {
    const keys = (b: ReturnType<typeof bank>) => computeAlerts(base({ banks: [b] }), "2026-12-10").map((a) => a.key);
    expect(keys(bank("2026-12-08T20:00:00Z"))).toContain("stale:s:2026-12-08");
    // 23:30 UTC del 7 è già l'8 a Roma: 2 giorni
    expect(keys(bank("2026-12-07T23:30:00Z"))).toContain("stale:s:2026-12-08");
    expect(keys(bank("2026-12-09T08:00:00Z")).some((k) => k.startsWith("stale"))).toBe(false);
    expect(keys(bank("2026-12-01T08:00:00Z", true)).some((k) => k.startsWith("stale"))).toBe(false);
    expect(keys(bank(null)).some((k) => k.startsWith("stale"))).toBe(false);
  });
});

vi.mock("server-only", () => ({}));
const { cronFailureMessage } = await import("@/lib/cron");

describe("errori del controllo serale", () => {
  it("nessun messaggio se è andato tutto bene, altrimenti gli errori con l'HTML protetto", () => {
    const run = { at: "", snapshot: true, alerts: 0, notified: 0 };
    expect(cronFailureMessage(run)).toBeNull();
    const msg = cronFailureMessage({ ...run, error: "Enable Banking 500: <html>", backupError: "GitHub 401 salvando il backup" })!;
    expect(msg).toContain("Enable Banking 500: &lt;html&gt;");
    expect(msg).toContain("Backup su GitHub: GitHub 401");
  });
});
