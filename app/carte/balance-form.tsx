import type { CreditCardView } from "@/lib/cards";

const it = (n: number | null) => (n !== null ? String(n).replace(".", ",") : "");

/** Lo speso da addebitare di una carta di credito, da aggiornare al volo. Gli altri campi tornano al server come sono salvati. */
export function BalanceForm({ card: c, back }: { card: CreditCardView; back?: boolean }) {
  return (
    <form className="inline-form" method="post" action="/api/cards">
      <input type="hidden" name="id" value={c.id} />
      <input type="hidden" name="name" value={c.name} />
      <input type="hidden" name="last4" value={c.last4 ?? ""} />
      <input type="hidden" name="limit" value={it(c.limit)} />
      <input type="hidden" name="chargeDay" value={c.chargeDay ?? ""} />
      {back && <input type="hidden" name="detail" value="1" />}
      <label>
        Speso
        <input name="balance" required inputMode="decimal" defaultValue={c.balance.toFixed(2).replace(".", ",")} aria-label={`Speso da addebitare su ${c.name}, in euro`} />
      </label>
      <button className="btn" type="submit">Aggiorna</button>
    </form>
  );
}
