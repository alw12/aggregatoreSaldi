import { catOptsOf } from "./categories";
/**
 * Risposte del bot Telegram ai comandi e ai pulsanti: testo HTML e tastiera. Dipendono solo dalla panoramica
 * già caricata (nessuna lettura in banca), così si possono testare (bot-replies.test.ts).
 */

import { changeSince, type Overview } from "./overview";
import type { Movement } from "./flows";
import { CATEGORIES, categorize, isCategory, spendingByCategory, type CatOpts, type CategoryKey } from "./categories";
import { budgetLines, forecastMonth, recurringDue, monthlyOf, recurringSpending } from "./budget";
import { overviewRunway } from "./runway-funds";
import { computeAlerts } from "./alerts";
import { moveDetails } from "./move-details";
import { displayParty } from "./party";
import { byAssetClass, byInstrument } from "./portfolio";
import { payoff } from "./finance";
import { debtOwed } from "./loan";
import { todayRome } from "./history";
import { escapeHtml as h, money } from "./spend-notify";
import { periodName, periodOf, periodRange, periodStart } from "./period";
import { previousPeriod } from "./compare";
import { BACK, COMMANDS, moveKey, type Button } from "./bot-commands";
import { coachMessage } from "./budget-coach";
import { defaultYear, reviewYears, yearMessage, yearReview } from "./year-review";
import { overviewPeriod } from "./pay-period";

export type { Button } from "./bot-commands";
export { COMMANDS, moveKey, spendButtons } from "./bot-commands";

export type Reply = { text: string; buttons: Button[][] };

const MENU: Button[][] = [
  [{ text: "Saldi", data: "c:saldi" }, { text: "Oggi", data: "c:oggi" }],
  [{ text: "Settimana", data: "c:settimana" }, { text: "Mese", data: "c:mese" }],
  [{ text: "Categorie", data: "c:categorie" }, { text: "Movimenti", data: "c:movimenti" }],
  [{ text: "Budget", data: "c:budget" }, { text: "Ricorrenti", data: "c:ricorrenti" }],
  [{ text: "Investimenti", data: "c:investimenti" }, { text: "Debiti e carte", data: "c:debiti" }],
  [{ text: "Assistente budget", data: "c:assistente" }, { text: "Il tuo anno", data: "c:anno" }],
  [{ text: "Viaggio", data: "c:viaggio" }, { text: "Da ricevere", data: "c:daricevere" }],
  [{ text: "Avvisi", data: "c:avvisi" }],
];

const shift = (iso: string, days: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
const eur = (n: number) => h(money(n));
const signed = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${eur(Math.abs(n))}`;
const shortDay = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("it-IT", { day: "numeric", month: "short", timeZone: "UTC" });
const readAt = (iso: string) =>
  new Intl.DateTimeFormat("it-IT", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Rome" }).format(new Date(iso));
const bar = (ratio: number) => {
  const full = Math.max(0, Math.min(10, Math.round(ratio * 10)));
  return "▓".repeat(full) + "░".repeat(10 - full);
};
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

const per = (o: Overview) => overviewPeriod(o);
/** " · 27 nov – 26 dic" quando il mese dei conti non è quello di calendario. */
const rangeOf = (o: Overview, key: string) => {
  const r = periodRange(key, per(o));
  return r ? ` · ${r}` : "";
};

const catOpts = (o: Overview): CatOpts => (catOptsOf(o));

/** Pulsante che apre la scheda di un movimento. */
function moveButton(m: Movement): Button[] {
  const name = clip(displayParty(m.party), 26);
  return [{ text: `${m.amount < 0 ? "−" : "+"}${money(Math.abs(m.amount), m.currency)} · ${name} · ${shortDay(m.date)}`, data: `mv:${moveKey(m.id)}` }];
}

const movesNote = (o: Overview) => (o.moves.length ? "" : "\n\n<i>Nessun movimento salvato: apri Movimenti su Saldi per leggerli dalle banche.</i>");

export function menuReply(): Reply {
  return { text: "Cosa vuoi vedere? Tocca un pulsante, oppure scrivi il nome di un negozio per cercarlo.", buttons: MENU };
}

export function helpReply(): Reply {
  const lines = COMMANDS.map(([c, d]) => `/${c} · ${h(d)}`);
  return {
    text: [
      "<b>Saldi su Telegram</b>",
      "Ti scrivo ogni spesa nuova appena la banca la mostra. Con i comandi vedi i dati salvati da Saldi (le banche si rileggono quando apri l’app e circa ogni 6 ore).",
      "",
      ...lines,
      "",
      "Scrivere un nome (es. <code>esselunga</code>) cerca tra i movimenti.",
    ].join("\n"),
    buttons: MENU,
  };
}

export function balancesReply(o: Overview, today: string): Reply {
  const t = o.totals;
  const w = changeSince(o.days, 7);
  const m = changeSince(o.days, 30);
  const rw = overviewRunway(o, today, per(o));
  const lines = [`<b>Patrimonio netto: ${eur(t.net)}</b>`];
  const parts = [`Liquidità ${eur(t.cash)}`, t.bonds ? `Con i buoni postali ${eur(t.liquid)}` : null, t.invested ? `Investimenti ${eur(t.invested)}` : null, t.cards ? `Carte −${eur(t.cards)}` : null, t.debts ? `Debiti −${eur(t.debts)}` : null];
  lines.push(parts.filter(Boolean).join(" · "));
  const changes = [w && `7 giorni ${signed(w.delta)}`, m && `30 giorni ${signed(m.delta)}`].filter(Boolean);
  if (changes.length) lines.push(changes.join(" · "));
  if (rw) lines.push(`Autonomia: ${rw.months.toLocaleString("it-IT", { maximumFractionDigits: 1 })} mesi di spese${rw.account ? ` con ${h(rw.account.label)}` : ""}`);
  if (t.beni) lines.push(`Con i beni: ${eur(t.netWithBeni)}`);
  for (const b of o.banks) {
    lines.push("", `<b>${h(b.bank)}</b>${b.fetchedAt ? ` · letto ${readAt(b.fetchedAt)}` : ""}${b.expired ? " · consenso scaduto" : ""}`);
    for (const a of b.accounts) lines.push(`• ${h(a.nick ?? a.label)}: ${a.amount === null ? "non letto" : h(money(a.amount, a.currency))}`);
  }
  if (o.manual.length) {
    lines.push("", "<b>Conti a mano</b>");
    for (const a of o.manual) lines.push(`• ${h(a.name)}: ${h(money(a.amount, a.currency))}`);
  }
  if (o.failed) lines.push("", `${o.failed} ${o.failed === 1 ? "conto non letto" : "conti non letti"}: escluso dai totali.`);
  return { text: lines.join("\n"), buttons: [[{ text: "Investimenti", data: "c:investimenti" }, { text: "Debiti e carte", data: "c:debiti" }], BACK] };
}

function moveLine(m: Movement, cat: CatOpts): string {
  const d = moveDetails(m);
  const extra = [d.place, d.time].filter(Boolean).join(", ");
  return `• ${eur(-m.amount)} ${h(d.merchant)}${extra ? ` (${h(extra)})` : ""} · ${h(CATEGORIES[categorize(m, cat)].label)}`;
}

export function todayReply(o: Overview, today: string): Reply {
  const cat = catOpts(o);
  const out = o.moves.filter((m) => m.date === today && m.kind === "out" && m.currency === "EUR");
  const income = o.moves.filter((m) => m.date === today && m.kind === "in").reduce((s, m) => s + m.amount, 0);
  const total = out.reduce((s, m) => s - m.amount, 0);
  const lines = [`<b>Oggi: ${eur(total)}</b> in ${out.length} ${out.length === 1 ? "spesa" : "spese"}`];
  lines.push(...out.map((m) => moveLine(m, cat)));
  if (income) lines.push("", `Entrate: ${eur(income)}`);
  const yesterday = o.moves.filter((m) => m.date === shift(today, -1) && m.kind === "out" && m.currency === "EUR").reduce((s, m) => s - m.amount, 0);
  if (yesterday) lines.push(`Ieri: ${eur(yesterday)}`);
  lines.push("", "<i>Le carte arrivano in banca anche 1-2 giorni dopo l’acquisto.</i>");
  return { text: lines.join("\n") + movesNote(o), buttons: [...out.slice(0, 8).map(moveButton), [{ text: "Settimana", data: "c:settimana" }, ...BACK]] };
}

/** Spese per categoria tra `from` e `to`, con un pulsante per categoria. `scope` dice ai pulsanti quale periodo usare. */
function categoryReply(o: Overview, title: string, from: string, to: string, scope: string, prev?: { from: string; to: string; label: string }): Reply {
  const cat = catOpts(o);
  const now = spendingByCategory(o.moves, from, to, cat);
  const total = now.reduce((s, c) => s + c.total, 0);
  const first = o.moves.at(-1)?.date;
  const before = prev && first && first <= prev.from ? new Map(spendingByCategory(o.moves, prev.from, prev.to, cat).map((c) => [c.key, c.total])) : null;
  const prevTotal = before ? [...before.values()].reduce((s, v) => s + v, 0) : null;
  const lines = [`${title}: <b>${eur(total)}</b>${prevTotal !== null ? ` (${signed(total - prevTotal)} ${prev!.label})` : ""}`, ""];
  for (const c of now) {
    const pct = total > 0 ? Math.round((c.total / total) * 100) : 0;
    const was = before?.get(c.key);
    lines.push(`${h(c.label)}: <b>${eur(c.total)}</b> · ${pct}%${was !== undefined && before ? ` · prima ${eur(was)}` : ""}`);
  }
  if (!now.length) lines.push("Nessuna spesa.");
  const rows: Button[][] = [];
  for (let i = 0; i < now.length; i += 2) rows.push(now.slice(i, i + 2).map((c) => ({ text: `${c.label} ${money(c.total)}`, data: `cat:${c.key}:${scope}` })));
  return { text: lines.join("\n") + movesNote(o), buttons: [...rows, BACK] };
}

export function weekReply(o: Overview, today: string): Reply {
  const from = shift(today, -6);
  return categoryReply(o, "Ultimi 7 giorni", from, today, "7", { from: shift(today, -13), to: shift(today, -7), label: "rispetto ai 7 prima" });
}

export function categoriesReply(o: Overview, today: string): Reply {
  const p = per(o);
  const month = periodOf(today, p);
  const prev = previousPeriod(month, today, o.moves, p) ?? undefined;
  return categoryReply(o, `Spese di ${periodName(month)}${rangeOf(o, month)}`, periodStart(month, p), today, "m", prev);
}

/** Le spese di una categoria nel periodo scelto (mese in corso o ultimi 7 giorni). */
export function categoryDetailReply(o: Overview, today: string, key: string, scope: string): Reply {
  if (!isCategory(key)) return menuReply();
  const cat = catOpts(o);
  const month = periodOf(today, per(o));
  const from = scope === "7" ? shift(today, -6) : periodStart(month, per(o));
  const c = spendingByCategory(o.moves, from, today, cat).find((x) => x.key === key);
  const label = CATEGORIES[key as CategoryKey].label;
  const when = scope === "7" ? "negli ultimi 7 giorni" : `a ${periodName(month)}${rangeOf(o, month)}`;
  if (!c) return { text: `${h(label)}: nessuna spesa ${when}.`, buttons: [BACK] };
  const limit = o.budget.limits[key as CategoryKey];
  const lines = [`<b>${h(label)} ${when}: ${eur(c.total)}</b> in ${c.moves.length} ${c.moves.length === 1 ? "spesa" : "spese"}`];
  if (limit && scope !== "7") lines.push(`Budget: ${bar(c.total / limit)} ${Math.round((c.total / limit) * 100)}% di ${eur(limit)}`);
  const parties = new Map<string, number>();
  for (const m of c.moves) parties.set(displayParty(m.party), (parties.get(displayParty(m.party)) ?? 0) - m.amount);
  lines.push("", "<b>Dove</b>", ...[...parties.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([p, v]) => `• ${h(p)}: ${eur(v)}`));
  const recent = [...c.moves].sort((a, b) => b.date.localeCompare(a.date));
  return { text: lines.join("\n"), buttons: [...recent.slice(0, 10).map(moveButton), [{ text: "Categorie", data: scope === "7" ? "c:settimana" : "c:categorie" }, ...BACK]] };
}

export function monthReply(o: Overview, today: string): Reply {
  const p = per(o);
  const month = periodOf(today, p);
  const f = forecastMonth(o.moves, today, p);
  const name = periodName(month);
  const lines = [`<b>${name[0].toUpperCase()}${name.slice(1)}</b>${rangeOf(o, month)}`, ""];
  lines.push(`Entrate: ${eur(f.income.sofar)}${f.basis ? ` · previste ${eur(f.income.expected)}` : ""}`);
  lines.push(`Uscite: ${eur(f.spending.sofar)}${f.basis ? ` · previste ${eur(f.spending.expected)}` : ""}`);
  if (f.invested) lines.push(`Messo da parte: ${eur(f.invested)}`);
  if (f.basis) lines.push(`Risparmio previsto: <b>${eur(f.saved)}</b> · conto ${signed(f.balance)}`);
  const goal = o.budget.goal;
  if (goal && f.basis) lines.push(`Obiettivo: ${eur(goal)} · ${f.saved >= goal ? "ci sei" : `mancano ${eur(goal - f.saved)}`}`);
  if (goal && f.basis && f.daysLeft > 0) {
    const room = f.income.expected - goal - f.spending.expected;
    lines.push(`Puoi ancora spendere circa ${eur(Math.max(0, room) / f.daysLeft)} al giorno oltre al solito`);
  }
  lines.push(`Giorni rimasti: ${f.daysLeft}`);
  const top = spendingByCategory(o.moves, periodStart(month, p), today, catOpts(o)).slice(0, 5);
  if (top.length) lines.push("", "<b>Dove vanno i soldi</b>", ...top.map((c) => `• ${h(c.label)}: ${eur(c.total)}`));
  if (!f.basis) lines.push("", "<i>Previsione non disponibile: servono almeno un mese intero di movimenti.</i>");
  return { text: lines.join("\n") + movesNote(o), buttons: [[{ text: "Categorie", data: "c:categorie" }, { text: "Budget", data: "c:budget" }], BACK] };
}

export function movesReply(o: Overview): Reply {
  const list = (o.rawMoves ?? o.moves).filter((m) => m.kind !== "internal").slice(0, 12);
  const lines = ["<b>Ultimi movimenti</b> (tocca per i dettagli)"];
  if (!list.length) lines.push("Nessun movimento salvato.");
  return { text: lines.join("\n") + movesNote(o), buttons: [...list.map(moveButton), BACK] };
}

/** Scheda di un movimento: tutto quello che dice la banca. */
export function moveDetailReply(o: Overview, key: string): Reply {
  const m = (o.rawMoves ?? o.moves).find((x) => moveKey(x.id) === key);
  if (!m) return { text: "Movimento non più tra quelli salvati.", buttons: [BACK] };
  const d = moveDetails(m);
  const cat = categorize(m, catOpts(o));
  const lines = [`<b>${h(money(m.amount, m.currency))}</b> · ${h(d.merchant)}`, ""];
  lines.push(`${h(new Date(`${d.date}T00:00:00Z`).toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }))}${d.time ? ` alle ${d.time}` : ""}`);
  if (d.booked) lines.push(`Contabilizzato il ${shortDay(d.booked)}`);
  if (d.place || d.address) lines.push(`Dove: ${h([d.address, d.place].filter(Boolean).join(", "))}`);
  lines.push(`Come: ${h(d.channelLabel)}${d.why ? ` <i>(${h(d.why)})</i>` : ""}`);
  if (d.card) lines.push(`Carta ****${h(d.card)}`);
  if (d.mcc) lines.push(`Esercente: ${h(d.mcc)}`);
  if (d.original) lines.push(`In valuta: ${h(d.original)}`);
  if (m.amount < 0) lines.push(`Categoria: ${h(CATEGORIES[cat].label)}`);
  lines.push(`Conto: ${h(m.account)}`);
  if (d.pending) lines.push("In attesa di contabilizzazione");
  if (d.note) lines.push(`Nota: ${h(d.note)}`);
  lines.push("", `<i>${h(clip(d.text, 400))}</i>`);
  const buttons: Button[][] = [];
  if (d.mapQuery) buttons.push([{ text: "Apri sulla mappa", url: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(d.mapQuery)}` }]);
  if (m.amount < 0) buttons.push([{ text: "Etichetta", data: `tm:${moveKey(m.id)}` }, { text: CATEGORIES[cat].label, data: `cm:${moveKey(m.id)}` }]);
  if (m.amount < 0) buttons.push([{ text: "Anticipata", data: `ca:${moveKey(m.id)}` }, { text: "Altre qui", data: `q:${clip(d.merchant, 40)}` }]);
  buttons.push(BACK);
  return { text: lines.join("\n"), buttons };
}

export function searchReply(o: Overview, query: string, today: string): Reply {
  const q = query.trim().toLowerCase();
  if (q.length < 2) return { text: "Scrivi almeno 2 lettere, es. <code>/cerca esselunga</code>.", buttons: [BACK] };
  const hits = (o.rawMoves ?? o.moves).filter((m) => m.kind !== "internal" && (m.party.toLowerCase().includes(q) || m.info?.text?.toLowerCase().includes(q)));
  if (!hits.length) return { text: `Nessun movimento con «${h(query)}».`, buttons: MENU };
  const spent = hits.filter((m) => m.amount < 0).reduce((s, m) => s - m.amount, 0);
  const cur = periodOf(today, per(o));
  const month = hits.filter((m) => m.amount < 0 && periodOf(m.date, per(o)) === cur).reduce((s, m) => s - m.amount, 0);
  const lines = [`<b>«${h(query)}»</b>: ${hits.length} movimenti dal ${shortDay(hits.at(-1)!.date)}`];
  if (spent) lines.push(`Speso in tutto: ${eur(spent)}${month ? ` · questo mese ${eur(month)}` : ""}`);
  return { text: lines.join("\n"), buttons: [...hits.slice(0, 10).map(moveButton), BACK] };
}

/** L'assistente del budget: cosa fare con i numeri del mese (lo stesso messaggio del lunedì). */
export function coachReply(o: Overview, today: string): Reply {
  const text = coachMessage({ moves: o.moves, limits: o.budget.limits, goal: o.budget.goal, today, cat: catOpts(o), p: per(o) });
  return { text: text + movesNote(o), buttons: [[{ text: "Budget", data: "c:budget" }, { text: "Categorie", data: "c:categorie" }], BACK] };
}

/** Il riepilogo dell'anno (quello in corso, o nelle prime settimane di gennaio quello appena finito). */
export function yearReply(o: Overview, today: string): Reply {
  const year = defaultYear(reviewYears(o.moves), today);
  const r = year ? yearReview(o.moves, year, today, catOpts(o), o.days) : null;
  return { text: r ? yearMessage(r) + movesNote(o) : "Nessun movimento letto finora: il riepilogo dell’anno arriva quando Saldi ha i movimenti delle banche.", buttons: [[{ text: "Mese", data: "c:mese" }, ...BACK]] };
}

export function budgetReply(o: Overview, today: string): Reply {
  const cat = catOpts(o);
  const p = per(o);
  const month = periodOf(today, p);
  const lines = [`<b>Budget di ${periodName(month)}</b>${rangeOf(o, month)}`];
  const tetti = budgetLines(o.moves, o.budget.limits, today, cat, p);
  if (tetti.length) {
    lines.push("");
    for (const l of tetti) lines.push(`${h(l.label)}: ${eur(l.spent)} di ${eur(l.limit)}\n${bar(l.spent / l.limit)} ${Math.round((l.spent / l.limit) * 100)}%${l.spent > l.limit ? ", superato" : ""}`);
  } else lines.push("Nessun tetto di spesa: si impostano dalla pagina Budget di Saldi.");
  const f = forecastMonth(o.moves, today, p);
  if (o.budget.goal) lines.push("", `Obiettivo di risparmio: ${eur(o.budget.goal)}${f.basis ? ` · previsto ${eur(f.saved)}, conto ${signed(f.balance)}` : ""}`);
  const due = recurringDue(recurringSpending(o.moves, today, cat), today, p);
  if (due.length) lines.push("", "<b>Ancora da pagare questo mese</b>", ...due.map((d) => `• ${shortDay(d.next)} ${h(displayParty(d.party))}: ${eur(d.amount)}`));
  return { text: lines.join("\n") + movesNote(o), buttons: [[{ text: "Mese", data: "c:mese" }, { text: "Ricorrenti", data: "c:ricorrenti" }], BACK] };
}

export function recurringReply(o: Overview, today: string): Reply {
  const rec = recurringSpending(o.moves, today, catOpts(o));
  const total = rec.reduce((s, r) => s + monthlyOf(r), 0);
  const lines = [`<b>Spese ricorrenti: ${eur(total)} al mese</b>`, ""];
  for (const r of rec) lines.push(`• ${h(displayParty(r.party))}: ${r.estimated ? "circa " : ""}${eur(r.amount)}${r.every ? ` ogni ${r.every} mesi` : ""} · ${h(CATEGORIES[r.category].label)} · prossima ${shortDay(r.next)}`);
  if (!rec.length) lines.push("Nessuna spesa che torna ogni mese tra i movimenti salvati.");
  return { text: lines.join("\n") + movesNote(o), buttons: [BACK] };
}

export function investmentsReply(o: Overview): Reply {
  const t = o.totals;
  const lines = [`<b>Investimenti: ${eur(t.invested)}</b>`];
  if (t.holdingsGain !== null && t.holdingsCost) lines.push(`Guadagno sul versato: ${signed(t.holdingsGain)} (${((t.holdingsGain / t.holdingsCost) * 100).toLocaleString("it-IT", { maximumFractionDigits: 1 })}%)`);
  const classes = byAssetClass(o.holdings);
  if (classes.length) lines.push(classes.map((c) => `${h(c.label)} ${eur(c.value)}`).join(" · "));
  const pos = byInstrument(o.holdings);
  if (pos.length) {
    lines.push("", "<b>Posizioni</b>");
    for (const p of pos.slice(0, 15)) lines.push(`• ${h(clip(p.name, 40))}: ${eur(p.value)}${p.gain !== null ? ` (${signed(p.gain)})` : ""}`);
  }
  if (o.bonds.length) {
    lines.push("", `<b>Buoni postali: ${eur(t.bonds)}</b>`);
    for (const b of o.bonds) lines.push(`• ${h(b.name)}: ${eur(b.value)} (versati ${eur(b.capital)})${b.matured ? " · scaduto" : ""}`);
  }
  if (o.portfolioError) lines.push("", "Prezzi non disponibili al momento.");
  if (!pos.length && !o.bonds.length) lines.push("Nessun investimento inserito in Saldi.");
  return { text: lines.join("\n"), buttons: [[{ text: "Saldi", data: "c:saldi" }, ...BACK]] };
}

export function debtsReply(o: Overview): Reply {
  const lines = [`<b>Debiti: ${eur(o.totals.debts)}</b>`];
  for (const d of o.debts) {
    const p = d.installment && d.rate !== null && d.rate !== undefined ? payoff(d.amount, d.installment, d.rate) : null;
    const info = [d.installment ? `rata ${eur(d.installment)}` : null, p ? `${p.months} mesi` : null, d.dueDate ? `scade ${shortDay(d.dueDate)}` : null].filter(Boolean);
    lines.push(`• ${h(d.name)}: ${eur(debtOwed(d, todayRome()))}${info.length ? ` · ${info.join(" · ")}` : ""}`);
  }
  if (!o.debts.length) lines.push("Nessun debito.");
  lines.push("", `<b>Carte: ${eur(o.totals.cards)} da addebitare</b>`);
  for (const c of o.cards) {
    const info = [c.limit ? `${bar(c.balance / c.limit)} ${Math.round((c.balance / c.limit) * 100)}% di ${eur(c.limit)}` : null, c.nextCharge ? `addebito ${shortDay(c.nextCharge)}` : null].filter(Boolean);
    lines.push(`• ${h(c.name)}: ${eur(c.balance)}${info.length ? `\n  ${info.join(" · ")}` : ""}`);
  }
  if (!o.cards.length) lines.push("Nessuna carta di credito inserita.");
  return { text: lines.join("\n"), buttons: [BACK] };
}

export function alertsReply(o: Overview, today: string): Reply {
  const alerts = computeAlerts(o, today);
  const lines = [`<b>Avvisi</b>`];
  lines.push(...(alerts.length ? alerts.map((a) => (a.level === "error" ? `• <b>${h(a.text)}</b>` : `• ${h(a.text)}`)) : ["Niente da sistemare."]));
  return { text: lines.join("\n"), buttons: [BACK] };
}

/** Comando scritto ("/saldi", "saldi", "/cerca bar") o pulsante ("c:saldi", "cat:spesa:m", "mv:abc", "q:bar") → risposta. */
export function replyFor(input: string, o: Overview, today: string): Reply {
  const raw = input.trim();
  if (raw.startsWith("cat:")) {
    const [, key, scope] = raw.split(":");
    return categoryDetailReply(o, today, key, scope ?? "m");
  }
  if (raw.startsWith("mv:")) return moveDetailReply(o, raw.slice(3));
  if (raw.startsWith("q:")) return searchReply(o, raw.slice(2), today);
  const m = raw.replace(/^c:/, "/").match(/^\/?([a-zà-ù]+)(?:@\w+)?\s*([\s\S]*)$/i);
  const cmd = m?.[1].toLowerCase() ?? "";
  const arg = m?.[2] ?? "";
  switch (cmd) {
    case "start":
    case "menu":
      return menuReply();
    case "aiuto":
    case "help":
      return helpReply();
    case "saldi":
    case "saldo":
    case "conti":
    case "patrimonio":
      return balancesReply(o, today);
    case "oggi":
      return todayReply(o, today);
    case "settimana":
      return weekReply(o, today);
    case "mese":
      return monthReply(o, today);
    case "categorie":
    case "spese":
      return categoriesReply(o, today);
    case "movimenti":
      return movesReply(o);
    case "budget":
      return budgetReply(o, today);
    case "assistente":
    case "consigli":
    case "coach":
      return coachReply(o, today);
    case "anno":
    case "riepilogo":
      return yearReply(o, today);
    case "ricorrenti":
    case "abbonamenti":
      return recurringReply(o, today);
    case "investimenti":
    case "portafoglio":
      return investmentsReply(o);
    case "debiti":
    case "carte":
      return debtsReply(o);
    case "avvisi":
      return alertsReply(o, today);
    case "cerca":
      return searchReply(o, arg, today);
    // Questi due li gestisce bot-actions (leggono e scrivono su Redis): qui
    // resta solo un aiuto, se per qualche motivo non ci arrivano
    case "posso":
      return {
        text: "<b>Posso permettermelo?</b>\nScrivi prezzo e cosa: <code>/posso 300 scarpe</code>, oppure a rate <code>/posso 1200 telefono in 12 rate</code>. Ti dico come cambiano saldo, budget e obiettivi.",
        buttons: [[{ text: "Menu", data: "c:menu" }]],
      };
    case "viaggio":
      return {
        text: "<b>Modalità viaggio</b>\nScrivi <code>/viaggio Lisbona 2026</code> per partire: ogni spesa fino al rientro avrà quell'etichetta e la sera ti arriva il totale. Per chiudere: <code>/viaggio fine</code>.",
        buttons: [[{ text: "Menu", data: "c:menu" }]],
      };
    case "daricevere":
    case "crediti":
      return {
        text: "<b>Da ricevere</b>\nTocca «Anticipata» sotto una spesa, oppure scrivi <code>/anticipo Marco 20</code>: quando arriva il bonifico di rimborso lo riconosco da solo.",
        buttons: [[{ text: "Menu", data: "c:menu" }]],
      };
  }
  // Testo libero: si cerca tra i movimenti
  return raw.startsWith("/") ? menuReply() : searchReply(o, raw, today);
}
