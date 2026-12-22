import { describe, expect, it } from "vitest";
import { buildCards, findCard } from "@/lib/card-list";
import { cardSpending } from "@/lib/card-spend";
import type { CreditCardView } from "@/lib/cards";
import type { Movement } from "@/lib/flows";

const today = "2026-11-20";
let n = 0;
const pay = (date: string, amount: number, last4: string): Movement =>
  ({ id: `m${n++}`, date, amount: -amount, currency: "EUR", party: "Negozio", info: { text: `PAGAMENTO POS NEGOZIO carta ****${last4}` }, account: "Intesa, conto", kind: "out" }) as Movement;
const credit = (id: string, last4: string | null): CreditCardView =>
  ({ id, name: `Credito ${id}`, last4, balance: 100, limit: 1000, chargeDay: 15, updatedAt: "2026-11-01T00:00:00Z", available: 900, nextCharge: "2026-12-15" }) as CreditCardView;

describe("elenco delle carte", () => {
  const moves = [pay("2026-11-03", 20, "1111"), pay("2026-11-04", 30, "2222")];
  const spend = cardSpending(moves, { today, withoutNumber: true });
  const cards = buildCards({
    credit: [credit("a", "2222"), credit("b", null)],
    spend,
    names: { "1111": "Bancomat", "3333": "Nuova" },
    links: { "3333": "Revolut, conto" },
    moves,
    today,
  });

  it("ogni carta una volta sola, con i pagamenti uniti alla carta di credito dalle stesse cifre", () => {
    expect(cards.map((c) => c.slug)).toEqual(["a", "b", "1111", "3333"]);
    expect(cards.map((c) => c.i)).toEqual([0, 1, 2, 3]);
    expect(cards[0]).toMatchObject({ name: "Credito a", spend: { current: 30 }, bills: null });
    expect(cards[1].spend).toBeNull();
    expect(cards[1].bills?.id).toBe("b");
    expect(cards[2]).toMatchObject({ name: "Bancomat", named: true, credit: null, spend: { current: 20 } });
    expect(cards[3]).toMatchObject({ spend: null, linkedTo: "Revolut, conto" });
  });
  it("si trova per id o per ultime 4 cifre", () => {
    expect(findCard(cards, "a")?.slug).toBe("a");
    expect(findCard(cards, "2222")?.slug).toBe("a");
    expect(findCard(cards, "1111")?.slug).toBe("1111");
    expect(findCard(cards, "9999")).toBeNull();
  });
});
