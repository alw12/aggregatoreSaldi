import "server-only";
import { catOptsOf } from "./categories";
import { kv } from "./store";
import type { Overview } from "./overview";
import type { Movement } from "./flows";
import { autoCategory, CATEGORIES, categorize, isCategory, type CategoryKey } from "./categories";
import { setCatRule } from "./cat-store";
import { displayParty, partyKey } from "./party";
import { addTag, allTagNames, loadTagStore } from "./tag-store";
import { resolveTags, sameTag } from "./tags";
import { endTrip, getTrip, startTrip, tagTripSpends } from "./trip-store";
import { tripOpen, tripStatusMessage, tripSummary } from "./trip";
import { loadCreditStatuses, newCredit, saveCredit } from "./credit-store";
import { owedMessage } from "./credits";
import { listDeadlines, saveDeadline } from "./deadline-store";
import { renewalOf, serviceName, trialDeadline, TRIAL_REMIND_DAYS } from "./trial";
import { escapeHtml as h, money } from "./spend-notify";
import { BACK, moveKey, type Button } from "./bot-commands";
import type { Reply } from "./bot-replies";
import { parsePurchase } from "./afford";
import { affordReply, checkPurchase } from "./afford-store";
import { siteUrl } from "./telegram";

/**
 * Comandi e pulsanti del bot che cambiano qualcosa: etichetta e categoria di una spesa, "anticipata per",
 * promemoria per disdire, modalità viaggio. Restituisce null per tutto il resto (lo gestisce replyFor).
 */

/** L'ultima spesa toccata con Etichetta o Anticipata: a lei vanno /etichetta e /anticipo scritti dopo. */
const TARGET = "saldi:tg:target";
type Target = { moveId: string; kind: "tag" | "credit" };

const eur = (n: number) => h(money(n));
const dayLong = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const shift = (iso: string, days: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
const what = (m: Movement) => `<b>${eur(-m.amount)}</b> · ${h(displayParty(m.party))}`;
const gone: Reply = { text: "Questa spesa non è più tra quelle salvate: riaprila dall’elenco dei movimenti.", buttons: [[{ text: "Movimenti", data: "c:movimenti" }, ...BACK]] };

async function setTarget(t: Target): Promise<void> {
  await kv()?.set(TARGET, t, { ex: 15 * 60 });
}
async function getTarget(kind: Target["kind"], o: Overview): Promise<Movement | null> {
  const t = await kv()?.get<Target>(TARGET).catch(() => null);
  return t && t.kind === kind ? ((o.rawMoves ?? o.moves).find((m) => m.id === t.moveId) ?? null) : null;
}

/** Le etichette da proporre: quella del viaggio in corso, poi le più recenti. */
async function recentTags(today: string): Promise<string[]> {
  const [store, trip] = await Promise.all([loadTagStore(), getTrip()]);
  const byDate = Object.values(store)
    .sort((a, b) => b.date.localeCompare(a.date))
    .flatMap((e) => e.tags);
  const out: string[] = tripOpen(trip, today) ? [trip.name] : [];
  for (const t of [...byDate, ...allTagNames(store)]) if (!out.some((x) => sameTag(x, t))) out.push(t);
  return out.slice(0, 6);
}

async function tagMenu(m: Movement, today: string): Promise<Reply> {
  await setTarget({ moveId: m.id, kind: "tag" });
  const names = await recentTags(today);
  const current = resolveTags([m], await loadTagStore()).get(m.id) ?? [];
  const buttons: Button[][] = [];
  const k = moveKey(m.id);
  const choices = names.filter((n) => !current.some((c) => sameTag(c, n)));
  for (let i = 0; i < choices.length; i += 2) buttons.push(choices.slice(i, i + 2).map((n) => ({ text: n, data: `ta:${k}:${moveKey(n)}` })));
  buttons.push(BACK);
  const lines = [`Etichetta per ${what(m)}`];
  if (current.length) lines.push(`Ha già: ${current.map(h).join(", ")}`);
  lines.push(choices.length ? "Tocca un’etichetta, o scrivine una nuova:" : "Scrivine una:", "<code>/etichetta Lisbona 2026</code>");
  return { text: lines.join("\n"), buttons };
}

async function applyTag(m: Movement, name: string): Promise<Reply> {
  const saved = await addTag(m, name);
  const store = await loadTagStore();
  const all = Object.values(store).filter((e) => e.tags.some((t) => sameTag(t, saved))).length;
  return {
    text: `Etichetta <b>${h(saved)}</b> su ${what(m)}\n${all} ${all === 1 ? "movimento" : "movimenti"} con questa etichetta. Il totale è in Saldi › Etichette.`,
    buttons: [[{ text: "Dettagli", data: `mv:${moveKey(m.id)}` }, ...BACK]],
  };
}

function categoryMenu(m: Movement, o: Overview): Reply {
  const cat = catOptsOf(o);
  const now = categorize(m, cat);
  const k = moveKey(m.id);
  const keys = (Object.keys(CATEGORIES) as CategoryKey[]).filter((c) => c !== now);
  const buttons: Button[][] = [];
  for (let i = 0; i < keys.length; i += 2) buttons.push(keys.slice(i, i + 2).map((c) => ({ text: CATEGORIES[c].label, data: `cs:${k}:${c}` })));
  buttons.push([{ text: `${CATEGORIES[now].label} del mese`, data: `cat:${now}:m` }, ...BACK]);
  return {
    text: `${what(m)} è in <b>${h(CATEGORIES[now].label)}</b>.\nScegli quella giusta: vale anche per le prossime spese a ${h(displayParty(m.party))}.`,
    buttons,
  };
}

async function applyCategory(m: Movement, key: CategoryKey, o: Overview): Promise<Reply> {
  const pk = partyKey(m.party);
  if (!pk) return { text: "Non riesco a riconoscere questa controparte: cambia la categoria dal sito, in Movimenti.", buttons: [BACK] };
  const auto = autoCategory(m, { installments: o.debts.flatMap((d) => (d.installment ? [d.installment] : [])) });
  // Se torna quella automatica, la correzione non serve più
  await setCatRule(pk, key === auto ? null : key);
  return {
    text: `${h(displayParty(m.party))} ora è in <b>${h(CATEGORIES[key].label)}</b>, anche per le prossime spese.`,
    buttons: [[{ text: `${CATEGORIES[key].label} del mese`, data: `cat:${key}:m` }, ...BACK]],
  };
}

async function trialReminder(m: Movement): Promise<Reply> {
  const renewal = renewalOf(m);
  const name = serviceName(m);
  const exists = (await listDeadlines()).some((d) => d.date === renewal && d.name.toLowerCase() === `disdici ${name}`.toLowerCase());
  if (!exists) await saveDeadline(trialDeadline(name, renewal, -m.amount));
  return {
    text: `Ok: ${dayLong(shift(renewal, -TRIAL_REMIND_DAYS))} ti ricordo di disdire <b>${h(name)}</b>, che si rinnova ${dayLong(renewal)}.\nSe decidi di tenerlo, elimina il promemoria da Saldi › Scadenze.`,
    buttons: [BACK],
  };
}

async function tripReply(arg: string, o: Overview, today: string): Promise<Reply> {
  const a = arg.trim();
  if (/^(fine|stop|basta|chiudi|termina)$/i.test(a)) {
    const t = await endTrip(today);
    if (!t) return { text: tripStatusMessage(null, null), buttons: [BACK] };
    return { text: tripStatusMessage(t, tripSummary((o.rawMoves ?? o.moves), t, today)) + "\n\nViaggio chiuso. Le spese con la carta che arrivano nei prossimi giorni prendono ancora l’etichetta.", buttons: [BACK] };
  }
  if (a) {
    const t = await startTrip(a, today);
    const n = await tagTripSpends((o.rawMoves ?? o.moves), today).catch(() => 0);
    return {
      text: `<b>Buon viaggio</b>\nDa oggi ogni spesa prende l’etichetta <b>${h(t.name)}</b>${n ? ` (già ${n} di oggi)` : ""} e la sera ti mando il conto.\nPer chiudere: <code>/viaggio fine</code>.`,
      buttons: [[{ text: "Fine viaggio", data: "c:viaggiofine" }, ...BACK]],
    };
  }
  const t = await getTrip();
  const active = !!t && !t.until;
  return { text: tripStatusMessage(t, t ? tripSummary((o.rawMoves ?? o.moves), t, today) : null), buttons: active ? [[{ text: "Fine viaggio", data: "c:viaggiofine" }, ...BACK]] : [BACK] };
}

/** "Marco Bianchi 20" → persona e importo (facoltativo, alla fine). */
function parseCredit(arg: string): { person: string; amount: number | null } {
  const m = arg.trim().match(/^(.*?)(?:\s+(\d+(?:[.,]\d{1,2})?)\s*€?)?$/);
  return { person: (m?.[1] ?? "").trim(), amount: m?.[2] ? Number(m[2].replace(",", ".")) : null };
}

export async function botAction(input: string, o: Overview, today: string): Promise<Reply | null> {
  const raw = input.trim();
  const byKey = (k: string) => (o.rawMoves ?? o.moves).find((x) => moveKey(x.id) === k) ?? null;
  const [prefix, k, extra] = raw.split(":");
  switch (prefix) {
    case "tm": {
      const m = byKey(k);
      return m ? tagMenu(m, today) : gone;
    }
    case "ta": {
      const m = byKey(k);
      if (!m) return gone;
      const name = (await recentTags(today)).find((n) => moveKey(n) === extra) ?? allTagNames(await loadTagStore()).find((n) => moveKey(n) === extra);
      return name ? applyTag(m, name) : tagMenu(m, today);
    }
    case "cm": {
      const m = byKey(k);
      return m ? categoryMenu(m, o) : gone;
    }
    case "cs": {
      const m = byKey(k);
      if (!m) return gone;
      return isCategory(extra) ? applyCategory(m, extra, o) : categoryMenu(m, o);
    }
    case "ca": {
      const m = byKey(k);
      if (!m) return gone;
      await setTarget({ moveId: m.id, kind: "credit" });
      return {
        text: `Per chi hai anticipato ${what(m)}?\nScrivi <code>/anticipo Marco Bianchi</code>, oppure <code>/anticipo Marco Bianchi 20</code> se ti deve solo una parte (se erano in più, un messaggio per persona).\nUsa il nome come compare sul bonifico: quando arriva lo segno da solo.`,
        buttons: [BACK],
      };
    }
    case "pr": {
      const m = byKey(k);
      return m ? trialReminder(m) : gone;
    }
  }

  const cmdMatch = raw.replace(/^c:/, "/").match(/^\/([a-zà-ù]+)(?:@\w+)?\s*([\s\S]*)$/i);
  if (!cmdMatch) return null;
  const cmd = cmdMatch[1].toLowerCase();
  const arg = cmdMatch[2] ?? "";
  switch (cmd) {
    case "posso": {
      const p = parsePurchase(arg);
      if (!p) return null; // l'aiuto lo dà replyFor
      return affordReply(p, await checkPurchase(p, o, today), await siteUrl());
    }
    case "viaggio":
      return tripReply(arg, o, today);
    case "viaggiofine":
      return tripReply("fine", o, today);
    case "etichetta": {
      const m = await getTarget("tag", o);
      if (!m) return { text: "Prima tocca «Etichetta» sotto una spesa, poi scrivi <code>/etichetta Nome</code>.", buttons: [BACK] };
      if (!arg.trim()) return tagMenu(m, today);
      return applyTag(m, arg);
    }
    case "anticipo":
    case "anticipata": {
      const m = await getTarget("credit", o);
      const { person, amount } = parseCredit(arg);
      // Senza una spesa toccata prima serve l'importo: "/anticipo Marco 20"
      if (!person || (!m && !amount)) return { text: "Tocca «Anticipata» sotto una spesa e scrivi <code>/anticipo Marco Bianchi</code>, oppure scrivi direttamente nome e importo: <code>/anticipo Marco Bianchi 20</code>.", buttons: [BACK] };
      const c = newCredit(person, amount, m, today);
      await saveCredit(c);
      // La spesa resta scelta per 15 minuti: per una cena pagata per più persone si scrive un /anticipo per ognuna
      const forWhat = m ? ` per ${h(displayParty(m.party))}` : "";
      return { text: `Segnato: <b>${h(c.person)}</b> ti deve ${eur(c.amount)}${forWhat}.\nQuando arriva il bonifico con il suo nome te lo scrivo.`, buttons: [[{ text: "Da ricevere", data: "c:daricevere" }, ...BACK]] };
    }
    case "daricevere":
    case "crediti": {
      const text = owedMessage(await loadCreditStatuses((o.rawMoves ?? o.moves), today));
      return { text: text ?? "Nessuno ti deve soldi. Per segnarne una tocca «Anticipata» sotto la spesa.", buttons: [BACK] };
    }
  }
  return null;
}
