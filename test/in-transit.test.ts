import { describe, expect, it } from "vitest";
import { investInTransit, overrideCaughtUp, topUpsInTransit } from "@/lib/in-transit";
import type { Movement } from "@/lib/flows";

let n = 0;
const mv = (date: string, amount: number, party: string, account: string, extra: Partial<Movement> = {}): Movement => ({ id: `t${n++}`, date, amount, currency: "EUR", party, account, kind: "internal", ...extra });
const CARD = "Carta, Mario", BANK = "Banca, Conto", SAVE = "Deposito, Conto";
const old = [mv("2026-11-02", 40, "Top-up by *1111", CARD), mv("2026-11-05", -40, "PAGAMENTO POS CARTA**1", BANK), mv("2026-11-10", 25, "Top-up by *2222", CARD), mv("2026-11-10", -25, "CARTA", SAVE)];
const accounts = [{ name: CARD }, { name: BANK }, { name: SAVE }];

describe("ricariche in viaggio", () => {
  const top = mv("2026-12-04", 60, "Top-up by *1111", CARD);

  it("senza l'addebito si toglie, con l'addebito no", () => {
    expect(topUpsInTransit([...old, top], accounts, "2026-12-05")).toEqual([{ date: "2026-12-04", amount: 60, to: CARD, from: BANK }]);
    expect(topUpsInTransit([...old, top, mv("2026-12-07", -60, "PAGAMENTO POS CARTA**1", BANK)], accounts, "2026-12-08")).toEqual([]);
  });

  it("due ricariche uguali e un addebito solo: ne resta una", () => {
    const again = mv("2026-12-05", 60, "Top-up by *1111", CARD);
    expect(topUpsInTransit([...old, top, again, mv("2026-12-06", -60, "CARTA", BANK)], accounts, "2026-12-06").map((x) => x.date)).toEqual(["2026-12-05"]);
  });

  it("dopo una settimana, o senza un conto che le addebita, non si toglie niente", () => {
    expect(topUpsInTransit([...old, top], accounts, "2026-12-12")).toEqual([]);
    expect(topUpsInTransit([top], accounts, "2026-12-05")).toEqual([]);
  });

  it("se il saldo di partenza è scritto a mano dopo la ricarica, è già tolta", () => {
    const manual = (at: string) => [{ name: CARD }, { name: BANK, manualAt: at }, { name: SAVE }];
    expect(topUpsInTransit([...old, top], manual("2026-12-04"), "2026-12-05")).toEqual([]);
    expect(topUpsInTransit([...old, top], manual("2026-12-01"), "2026-12-05")).toHaveLength(1);
  });
});

describe("piano di accumulo in viaggio", () => {
  const m = [mv("2026-11-30", -75, "DOMICILIAZIONE (ADDEBITO DIRETTO SEPA) Mario", BANK, { kind: "invest" }), mv("2026-11-30", -90, "Bonifico per accantonamento", BANK, { kind: "invest", toOwn: true })];
  it("conta finché le posizioni non sono state aggiornate dopo l'acquisto", () => {
    expect(investInTransit(m, "2026-11-30", "2026-12-01").map((x) => x.amount)).toEqual([75]);
    expect(investInTransit(m, "2026-12-02", "2026-12-02")).toEqual([]);
    expect(investInTransit(m, "2026-11-20", "2026-12-10")).toEqual([]);
    expect(investInTransit(m, null, "2026-12-01")).toEqual([]);
  });
});

describe("saldo scritto a mano", () => {
  const o = { amount: 100, updatedAt: "2026-12-04T08:00:00Z" };
  const bank = (amount: number | null, fetchedAt: string, stale = false) => ({ amount, fetchedAt, stale });
  it("torna a valere la banca quando una lettura fatta dopo dice lo stesso", () => {
    expect(overrideCaughtUp(o, bank(100, "2026-12-04T09:00:00Z"))).toBe(true);
    expect(overrideCaughtUp(o, bank(120, "2026-12-04T09:00:00Z"))).toBe(false);
    expect(overrideCaughtUp(o, bank(100, "2026-12-04T07:00:00Z"))).toBe(false);
    expect(overrideCaughtUp(o, bank(100, "2026-12-04T09:00:00Z", true))).toBe(false);
    expect(overrideCaughtUp({ ...o, matchedAt: "x" }, bank(80, "2026-12-06T09:00:00Z"))).toBe(true);
  });
});
