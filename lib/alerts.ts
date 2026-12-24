import { catOptsOf } from "./categories";
import type { Overview } from "./overview";
import { BUDGET_WARN, budgetLines } from "./budget";
import { periodName, periodOf } from "./period";
import { accountHref, OVERRIDE_DAYS, shortName } from "./accounts";
import { findOddities, microCfg } from "./anomalies";
import { overviewPeriod } from "./pay-period";
import { changedInstallment } from "./loan-payments";
import { liquidAccounts } from "./runway-funds";
import { isWithdrawal, looksLikeCash } from "./withdrawals";

/** Qualcosa da sistemare: mostrato in panoramica e inviato come notifica dal job giornaliero. */
export type Alert = {
  key: string; // stabile finché la situazione non cambia: evita di notificare due volte la stessa cosa
  level: "warn" | "error";
  text: string;
  href: string;
};

const eur = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" }).format(n);
const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("it-IT", { day: "numeric", month: "long", timeZone: "UTC" });
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

export const CARD_THRESHOLD = 0.8;
/** Dopo quanti giorni senza una lettura riuscita un saldo è "vecchio". */
export const STALE_DAYS = 2;
const romeDay = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome" }).format(new Date(iso));

export function computeAlerts(o: Overview, today: string): Alert[] {
  const out: Alert[] = [];

  for (const b of o.banks) {
    if (b.expired) out.push({ key: `consent-expired:${b.sessionId}`, level: "error", text: `Il consenso di ${b.bank} è scaduto: ricollega la banca.`, href: "/connect" });
    else if (b.daysLeft <= 14)
      out.push({
        key: `consent:${b.sessionId}:${b.daysLeft <= 3 ? "3" : "14"}`,
        level: b.daysLeft <= 3 ? "error" : "warn",
        text: `Il consenso di ${b.bank} scade ${b.daysLeft === 0 ? "oggi" : `tra ${b.daysLeft} ${b.daysLeft === 1 ? "giorno" : "giorni"}`}: ricollegala per non perdere l’accesso.`,
        href: "/connect",
      });
  }
  // Saldi fermi: la banca non risponde da giorni, ma la panoramica mostra ancora l'ultima lettura come se fosse di oggi
  for (const b of o.banks) {
    if (b.expired || !b.fetchedAt) continue;
    const last = romeDay(b.fetchedAt);
    const days = daysBetween(last, today);
    if (days >= STALE_DAYS)
      out.push({ key: `stale:${b.sessionId}:${last}`, level: "warn", text: `I saldi di ${b.bank} sono fermi al ${day(last)}: la banca non risponde da ${days} giorni.`, href: "/" });
  }
  // Saldi scritti a mano su un conto collegato: coprono quello della banca finché non li togli, ed è facile scordarli
  for (const b of o.banks) {
    for (const a of b.accounts) {
      if (!a.manualAt || a.amount === null) continue;
      const since = romeDay(a.manualAt);
      const days = daysBetween(since, today);
      const bank = a.bankAmount ?? null;
      if (days < OVERRIDE_DAYS) continue;
      const cur = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: a.currency, useGrouping: "always" }).format(n);
      out.push({
        key: `override:${a.uid}:${since}`,
        level: "warn",
        text:
          `${shortName(b.bank, a, b.accounts.length)} è fermo a ${cur(a.amount)}, scritto a mano il ${day(since)}` +
          (bank === null ? "." : Math.abs(bank - a.amount) < 0.005 ? ": la banca ora dice lo stesso, puoi togliere la correzione." : `: la banca dice ${cur(bank)}.`),
        href: accountHref(a.uid),
      });
    }
  }
  const unread = o.banks.filter((b) => !b.expired).flatMap((b) => b.accounts.filter((a) => a.amount === null).map((a) => `${b.bank} ${a.nick ?? a.label}`));
  if (unread.length) out.push({ key: `unread:${today}`, level: "warn", text: `Non riesco a leggere ${unread.join(", ")}: il totale non lo include.`, href: "/" });

  for (const c of o.cards) {
    if (c.limit && c.balance / c.limit >= CARD_THRESHOLD)
      out.push({
        key: `card:${c.id}:${c.nextCharge ?? ""}`,
        level: c.balance >= c.limit ? "error" : "warn",
        text: `La carta ${c.name} è al ${Math.round((c.balance / c.limit) * 100)}% del plafond (${eur(c.balance)} su ${eur(c.limit)}).`,
        href: "/carte",
      });
  }
  const charges = o.cards.filter((c) => c.balance > 0 && c.nextCharge && daysBetween(today, c.nextCharge) <= 3 && daysBetween(today, c.nextCharge) >= 0);
  const charging = charges.reduce((s, c) => s + c.balance, 0);
  for (const c of charges)
    out.push({
      key: `charge:${c.id}:${c.nextCharge}`,
      level: o.totals.cash < charging ? "error" : "warn",
      text: `Il ${day(c.nextCharge!)} la carta ${c.name} addebita ${eur(c.balance)}${o.totals.cash < charging ? ": la liquidità non basta" : ""}.`,
      href: "/carte",
    });

  for (const d of o.debts) {
    if (!d.dueDate) continue;
    const left = daysBetween(today, d.dueDate);
    if (left < 0) out.push({ key: `debt-late:${d.id}:${d.dueDate}`, level: "error", text: `${d.name}: la scadenza del ${day(d.dueDate)} è passata.`, href: "/debiti" });
    else if (left <= 7)
      out.push({ key: `debt:${d.id}:${d.dueDate}`, level: "warn", text: `${d.name}: ${eur(d.amount)} da restituire entro il ${day(d.dueDate)}.`, href: "/debiti" });
  }

  for (const b of o.bonds) if (b.matured) out.push({ key: `bond:${b.id}`, level: "warn", text: `Il buono ${b.name} è scaduto: non frutta più, incassalo.`, href: "/buoni" });

  for (const b of o.bonds)
    if (b.looksLikeMaturity)
      out.push({ key: `bond-value:${b.id}`, level: "warn", text: `Il valore di oggi del buono ${b.name} sembra quello a scadenza: finché non lo correggi il patrimonio netto è provvisorio.`, href: "/buoni" });

  // La rata passata sul conto non è quella scritta nel debito
  for (const d of o.debts) {
    const c = d.installment && d.amount > 0 ? changedInstallment(o.rawMoves ?? o.moves ?? [], d.installment) : null;
    if (c && daysBetween(c.date, today) <= 40)
      out.push({ key: `rate:${d.id}:${c.amount.toFixed(2)}`, level: "warn", text: `${d.name}: l’ultima rata è stata di ${eur(c.amount)}, non di ${eur(d.installment!)}. Controlla il perché e aggiorna il debito.`, href: "/debiti" });
  }

  // Un prestito senza contratto né tasso: residuo, patrimonio e voto di salute restano approssimati
  for (const d of o.debts)
    if (d.installment && d.amount > 0 && !d.loan && !d.rate)
      out.push({ key: `loan-data:${d.id}`, level: "warn", text: `${d.name}: scrivi i numeri del contratto, così il debito conta per il capitale che resta e non per la somma delle rate.`, href: `/debiti?edit=${d.id}#modulo` });

  // Il fondo emergenze contato su tutti i soldi: sembra quasi pieno anche quando il conto dedicato non lo è
  for (const g of o.goals ?? [])
    if (g.link.kind === "cash" && /emergenz/i.test(g.name) && liquidAccounts(o).length > 1)
      out.push({ key: `goal-cash:${g.id}`, level: "warn", text: `L’obiettivo ${g.name} conta tutta la liquidità, anche i soldi per le spese: collegalo al conto dove tieni le emergenze.`, href: `/obiettivi?edit=${g.id}#modulo` });

  // Prelievi contati come spese quando c'è già un conto Contanti
  if (o.atmOn === false && o.manual.some((a) => looksLikeCash(a.name))) {
    const taken = (o.rawMoves ?? []).filter((m) => m.kind === "out" && daysBetween(m.date, today) <= 30 && isWithdrawal(m));
    if (taken.length)
      out.push({ key: `atm-off:${today.slice(0, 7)}`, level: "warn", text: `I prelievi al bancomat contano come spese (${eur(taken.reduce((s, m) => s - m.amount, 0))} negli ultimi 30 giorni): in Conti puoi farli passare al conto Contanti.`, href: "/conti#prelievi" });
  }

  // Budget per categoria: un avviso all'80% e uno quando si supera, una volta al mese ciascuno
  const per = overviewPeriod(o);
  const month = periodOf(today, per);
  const monthName = periodName(month);
  for (const b of budgetLines(o.moves ?? [], o.budget?.limits ?? {}, today, catOptsOf(o), per)) {
    const ratio = b.spent / b.limit;
    if (ratio < BUDGET_WARN) continue;
    const over = ratio >= 1;
    out.push({
      key: `budget:${b.key}:${month}:${over ? "100" : "80"}`,
      level: over ? "error" : "warn",
      text: over
        ? `${b.label}: hai speso ${eur(b.spent)}, oltre il budget di ${monthName} (${eur(b.limit)}).`
        : `${b.label}: hai già speso ${eur(b.spent)} dei ${eur(b.limit)} di budget di ${monthName}.`,
      href: "/budget",
    });
  }

  // Cose strane tra le spese degli ultimi giorni: il link apre i movimenti di quella controparte
  for (const odd of findOddities(o.moves ?? [], today, catOptsOf(o), microCfg(o.budget?.micro))) {
    out.push({ key: odd.key, level: "warn", text: odd.text, href: `/categorie?p=${encodeURIComponent(odd.party)}` });
  }

  if (o.portfolioError) out.push({ key: `portfolio:${today}`, level: "warn", text: "Prezzi del portafoglio non disponibili al momento.", href: "/portfolio" });

  return out.sort((a, b) => (a.level === b.level ? 0 : a.level === "error" ? -1 : 1));
}
