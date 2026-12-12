import "server-only";
import { redis } from "./store";
import type { Movement } from "./flows";
import { listCatRules, listPatterns } from "./cat-store";
import { getBudget } from "./budget-store";
import { periodCfg } from "./period";
import { todayRome } from "./history";
import { MAX_SINGLE, duplicateMessage, duplicateTransfer, liveMessage, pickNewSpending, spendMessage, spendSummary, fingerprint, type LiveSpend, type SentSpend } from "./spend-notify";
import { notifySince, sendTelegram, telegramChat, telegramConfigured } from "./telegram";
import { BACK, moveKey, spendButtons } from "./bot-commands";
import { loadTags } from "./tag-store";
import { isFirstSubscriptionCharge } from "./trial";

/** Spese comunicate su Telegram (id del movimento → impronta) e pagamenti arrivati dal telefono. */
const SENT = "saldi:tg:sent";
const LIVE = "saldi:tg:live";
const KEEP_DAYS = 30;
const LIVE_DAYS = 10;

const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

export type SpendRun = { at: string; notified: number; silent: number; duplicates?: number; error?: string };
const LAST = "saldi:tg:last";

export async function lastSpendRun(): Promise<SpendRun | null> {
  return (await redis()?.get<SpendRun>(LAST)) ?? null;
}

/**
 * Dopo ogni lettura dei movimenti dalla banca: manda su Telegram le spese nuove. Ogni movimento si "prenota"
 * con HSETNX prima dell'invio, così due letture insieme (più pagine aperte, job) non lo mandano due volte;
 * se Telegram non risponde la prenotazione si toglie e ci si riprova alla lettura dopo.
 */
export async function notifyNewSpending(moves: Movement[]): Promise<number> {
  const r = redis();
  if (!r || !telegramConfigured() || !(await telegramChat())) return 0;
  const today = todayRome();
  const [sent, liveMap, since, rules, budget, patterns] = await Promise.all([
    r.hgetall<Record<string, SentSpend>>(SENT).then((x) => x ?? {}),
    r.hgetall<Record<string, LiveSpend>>(LIVE).then((x) => x ?? {}),
    notifySince(),
    listCatRules().catch(() => ({})),
    getBudget().catch(() => null),
    listPatterns().catch(() => []),
  ]);
  const pick = pickNewSpending(moves, sent, Object.values(liveMap), since, today);
  const claimed: Movement[] = [];
  const fresh: Movement[] = []; // anche quelli senza messaggio proprio: un bonifico doppio si avvisa comunque
  for (const m of [...pick.notify, ...pick.silent]) {
    if (await r.hsetnx(SENT, m.id, { fp: fingerprint(m), date: m.date } satisfies SentSpend)) {
      fresh.push(m);
      if (pick.notify.includes(m)) claimed.push(m);
    }
  }
  if (pick.usedLive.length) await r.hdel(LIVE, ...pick.usedLive);

  const run: SpendRun = { at: new Date().toISOString(), notified: 0, silent: pick.silent.length };
  try {
    if (claimed.length > MAX_SINGLE) {
      await sendTelegram(spendSummary(claimed, today), [[{ text: "🧾 Oggi", data: "c:oggi" }, { text: "📋 Movimenti", data: "c:movimenti" }], BACK]);
      run.notified = claimed.length;
    } else {
      // Le etichette (anche quella del viaggio in corso, data appena prima) compaiono nel messaggio
      const tags = await loadTags(claimed).catch(() => new Map<string, string[]>());
      for (const m of claimed) {
        const tagLine = tags.get(m.id)?.length ? `\n🔖 ${tags.get(m.id)!.map((t) => t.replace(/[<>&]/g, "")).join(", ")}` : "";
        await sendTelegram(spendMessage(m, today, moves, { rules, patterns }, periodCfg(budget)) + tagLine, spendButtons(m, { rules, patterns }, { trial: isFirstSubscriptionCharge(m, moves, { rules, patterns }) }));
        run.notified++;
      }
    }
  } catch (e) {
    run.error = e instanceof Error ? e.message.slice(0, 200) : String(e);
    const unsent = claimed.length > MAX_SINGLE ? claimed : claimed.slice(run.notified);
    if (unsent.length) await r.hdel(SENT, ...unsent.map((m) => m.id)).catch(() => undefined);
  }
  // Bonifici doppi: stessa persona, stesso importo, a pochi giorni. Un avviso a coppia, dopo il messaggio della spesa
  const warned = new Set<string>();
  for (const m of fresh) {
    const twin = duplicateTransfer(m, moves);
    if (!twin || warned.has(twin.id)) continue;
    warned.add(m.id);
    try {
      await sendTelegram(duplicateMessage(m, twin, today), [[{ text: "🔎 Dettagli", data: `mv:${moveKey(m.id)}` }, { text: "📋 Movimenti", data: "c:movimenti" }], BACK]);
      run.duplicates = (run.duplicates ?? 0) + 1;
    } catch (e) {
      run.error ??= e instanceof Error ? e.message.slice(0, 200) : String(e);
    }
  }
  if (claimed.length || run.duplicates || run.error) await r.set(LAST, run).catch(() => undefined);

  // Il registro tiene solo l'ultimo mese, i pagamenti dal telefono 10 giorni
  const oldSent = Object.entries(sent).filter(([, s]) => s.date < daysAgo(KEEP_DAYS)).map(([id]) => id);
  if (oldSent.length) await r.hdel(SENT, ...oldSent).catch(() => undefined);
  const oldLive = Object.values(liveMap).filter((l) => l.date < daysAgo(LIVE_DAYS)).map((l) => l.id);
  if (oldLive.length) await r.hdel(LIVE, ...oldLive).catch(() => undefined);
  return run.notified;
}

/**
 * Pagamento arrivato dal telefono (automazione "Transazione" di Comandi su iPhone): avviso subito, e lo si
 * ricorda per non ripeterlo quando la banca mostrerà lo stesso importo.
 */
export async function notifyLivePayment(p: { amount: number; currency: string; merchant: string; card?: string; place?: string }): Promise<void> {
  const r = redis();
  if (!r) throw new Error("Storage non configurato");
  const now = new Date();
  const time = new Intl.DateTimeFormat("it-IT", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Rome" }).format(now);
  const sent = await sendTelegram(liveMessage({ ...p, time }, { rules: await listCatRules().catch(() => ({})) }), [[{ text: "🧾 Oggi", data: "c:oggi" }, { text: "🗓 Mese", data: "c:mese" }], BACK]);
  if (!sent) throw new Error("Telegram non collegato: collega il bot dalla pagina Avvisi");
  if (p.currency === "EUR") {
    const entry: LiveSpend = { id: crypto.randomUUID(), cents: Math.round(p.amount * 100), date: todayRome(now), merchant: p.merchant };
    await r.hset(LIVE, { [entry.id]: entry });
  }
}

/** Token per l'automazione del telefono: derivato dai segreti dell'app, cambia se cambiano AUTH_SECRET o APP_PASSWORD. */
export async function liveToken(): Promise<string | null> {
  const secret = process.env.AUTH_SECRET;
  const pw = process.env.APP_PASSWORD;
  if (!secret || !pw) return null;
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`saldi-live-spend|${secret}|${pw}`));
  return Buffer.from(d).toString("hex").slice(0, 40);
}
