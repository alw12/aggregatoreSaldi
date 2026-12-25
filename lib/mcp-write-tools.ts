import "server-only";
import type { Tool } from "./mcp";
import { kv } from "./store";
import { loadOverview } from "./overview";
import { todayRome } from "./history";
import { autoCategory, CATEGORIES, catOptsOf, isCategory, type CategoryKey } from "./categories";
import { listCustomCategories, setCatRule } from "./cat-store";
import { displayParty, partyKey } from "./party";
import { addTag, loadTagStore, removeTag } from "./tag-store";
import { resolveTags, sameTag } from "./tags";
import { getManualAccount, listManualAccounts, saveManualAccount, type ManualAccount } from "./manual";
import { getManualMove, isManualId, removeManualMove } from "./manual-moves";
import { addManualMove, SameMoveError } from "./add-move";
import { classify, type Kind, type Movement } from "./flows";
import { LOAD_DAYS } from "./move-archive";
import { keepGlide } from "./limit-plan";
import { getDeadline, removeDeadline, saveDeadline } from "./deadline-store";
import { afterDone, MAX_REMIND_DAYS, type Deadline, type Repeat } from "./deadlines";
import { goalAccounts, getGoal, removeGoal, saveGoal } from "./goal-store";
import type { GoalLink } from "./goals";
import { getCredit, newCredit, removeCredit, saveCredit } from "./credit-store";
import type { CreditPayment } from "./credits";
import { getBudget, saveBudget } from "./budget-store";
import { listSubMarks, setSubMark } from "./extras-store";
import { closedKey } from "./sub-reminders";
import { subscriptions } from "./subscriptions";
import { endTrip, startTrip, tagTripSpends } from "./trip-store";

/**
 * Gli strumenti del connettore che cambiano dati di Saldi: le stesse operazioni (e gli stessi controlli)
 * dei moduli del sito e dei pulsanti del bot. Nessuno sposta soldi né parla con le banche: cambiano solo
 * quello che Saldi tiene per sé (scadenze, obiettivi, crediti, etichette, categorie, budget, saldi a mano).
 * Si possono spegnere dalla pagina Claude: allora il connettore torna di sola lettura.
 */

const WRITE_KEY = "saldi:oauth:write";

/** Modifiche da Claude permesse? Accese se non si è mai scelto. */
export async function writeEnabled(): Promise<boolean> {
  const v = await kv()?.get<string | boolean>(WRITE_KEY).catch(() => null);
  return v === null || v === undefined ? true : v === true || v === "on";
}

export async function setWriteEnabled(on: boolean): Promise<void> {
  const r = kv();
  if (!r) throw new Error("Storage non configurato");
  await r.set(WRITE_KEY, on ? "on" : "off");
}

export const READ_ONLY_NOTE = "Tutti gli strumenti sono in sola lettura: l'utente ha spento le modifiche da Claude nella pagina Claude di Saldi.";

export const WRITE_INSTRUCTIONS = [
  "Puoi anche cambiare i dati di Saldi (mai spostare soldi né leggere le banche): `aggiungi_movimento`, `elimina_movimento`, `etichetta_movimento`, `categoria_controparte`, `aggiorna_conto_manuale`, `salva_scadenza`, `chiudi_scadenza`, `chiudi_spesa_fissa`, `salva_obiettivo`, `elimina_obiettivo`, `registra_credito`, `aggiorna_credito`, `imposta_tetto_budget`, `viaggio`.",
  "Gli `id` da passare li danno gli strumenti di lettura (`movimenti`, `conti`, `scadenze`, `obiettivi`, `crediti_persone`). Cambia qualcosa solo se l'utente lo chiede, e dopo digli in breve cosa hai cambiato.",
  "`aggiungi_movimento` è per le spese e le entrate che nessuna banca collegata leggerà (contanti, conti manuali): quelle dei conti collegati arrivano da sole, scriverle a mano le conterebbe due volte.",
].join(" ");

const r2 = (n: number) => Math.round(n * 100) / 100;
const DATE = "^\\d{4}-\\d{2}-\\d{2}$";
const MONTH = "^\\d{4}-(0[1-9]|1[0-2])$";
const NO_PSU = { "Psu-Ip-Address": "127.0.0.1" };
/** YYYY-MM-DD di un giorno che esiste (niente 30 febbraio). */
const validDate = (s: string) => {
  if (!new RegExp(DATE).test(s)) return false;
  const t = Date.parse(`${s}T00:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === s;
};
const str = (v: unknown) => (typeof v === "string" ? v.trim() : undefined);
const num = (v: unknown) => (typeof v === "number" ? v : undefined);

/** I movimenti già salvati (mai una lettura dalle banche), una volta sola per richiesta. */
function context() {
  let o: ReturnType<typeof loadOverview> | null = null;
  const overview = () => (o ??= loadOverview(NO_PSU, { cacheOnly: true }));
  const move = async (id: unknown): Promise<Movement> => {
    const ov = await overview();
    const m = typeof id === "string" ? (ov.rawMoves ?? ov.moves).find((x) => x.id === id) : undefined;
    if (!m) throw new Error("Movimento non trovato: prendi l'id da `movimenti`.");
    return m;
  };
  return { overview, move };
}

const moveOut = (m: Movement) => ({ id: m.id, data: m.date, importo: r2(m.amount), controparte: displayParty(m.party) });
const KINDS = ["in", "out", "invest", "internal"] as const;

/** Il conto manuale per id (da `conti`) o per nome, senza maiuscole. */
function findManual(accounts: ManualAccount[], raw: string): ManualAccount | null {
  const q = raw.trim().toLowerCase();
  return accounts.find((a) => a.id === raw.trim()) ?? accounts.find((a) => a.name.trim().toLowerCase() === q) ?? null;
}

/** "manuale", "liquidita", "patrimonio" o "conto:<id>" (l'id del conto da `conti`). */
function parseLink(raw: string): GoalLink | null {
  if (raw === "manuale") return { kind: "manual" };
  if (raw === "liquidita") return { kind: "cash" };
  if (raw === "patrimonio") return { kind: "net" };
  if (raw.startsWith("conto:") && raw.length > 6) return { kind: "account", id: raw.slice(6) };
  return null;
}

export function buildWriteTools(): Tool[] {
  const ctx = context();
  const catKeys = () => Object.keys(CATEGORIES).join(", ");

  return [
    {
      name: "aggiungi_movimento",
      title: "Aggiungi un movimento a mano",
      write: "change",
      description:
        "Scrive un movimento che nessuna banca collegata legge: una spesa in contanti, un'entrata su un conto manuale, un pagamento da un conto non collegato. Entra in movimenti, categorie, budget, report e medie come quelli delle banche. `importo` con il segno: negativo = spesa, positivo = entrata. Con `conto` (id o nome di un conto manuale da `conti`) il saldo di quel conto si aggiorna insieme, a meno di `aggiorna_saldo` = no. `categoria` vale per tutte le spese a quella controparte, come `categoria_controparte`. Non usarlo per i movimenti dei conti collegati: arrivano da soli e verrebbero contati due volte.",
      inputSchema: {
        type: "object",
        properties: {
          importo: { type: "number", description: "Importo con il segno: −12.50 spesa, +100 entrata" },
          controparte: { type: "string", description: "Dove o da chi, es. Mercato rionale, Pizzeria Da Gino, Nonna" },
          data: { type: "string", description: "Data YYYY-MM-DD (default oggi; non nel futuro: per quelle usa `salva_scadenza`)", pattern: DATE },
          conto: { type: "string", description: "id o nome del conto manuale (da `conti`, `conti_manuali`), es. Contanti. Assente = nessun conto" },
          aggiorna_saldo: { type: "string", description: "Con `conto`: si (default) cambia anche il saldo del conto, no lo lascia com'è (se l'hai già aggiornato)", enum: ["si", "no"] },
          tipo: { type: "string", description: "in = entrata, out = spesa, invest = messo da parte, internal = giroconto tra conti tuoi. Default: dal segno e dalla controparte", enum: KINDS },
          categoria: { type: "string", description: "Per una spesa: chiave della categoria (spesa, ristoranti, trasporti, casa, abbonamenti, salute, shopping, rate, banca, altro, o personalizzata x_…). Default: quella automatica" },
          nota: { type: "string", description: "Nota (facoltativa)" },
          doppio: { type: "string", description: "si = scrivilo anche se ce n'è già uno uguale (stessa data, importo e controparte)", enum: ["si", "no"] },
        },
        required: ["importo", "controparte"],
        additionalProperties: false,
      },
      run: async (args) => {
        await listCustomCategories();
        const today = todayRome();
        const amount = r2(num(args.importo) ?? 0);
        if (!amount) throw new Error("L'importo non può essere zero (`importo`, negativo per una spesa)");
        const party = (str(args.controparte) ?? "").replace(/\s+/g, " ").slice(0, 80);
        if (!party) throw new Error("Scrivi dove o da chi (`controparte`)");
        const date = str(args.data) ?? today;
        if (!validDate(date)) throw new Error("Data non valida (`data`, YYYY-MM-DD)");
        if (date > today) throw new Error("La data è nel futuro: per una spesa che deve ancora arrivare usa `salva_scadenza`.");
        const oldest = new Date(Date.parse(`${today}T00:00:00Z`) - LOAD_DAYS * 86_400_000).toISOString().slice(0, 10);
        if (date < oldest) throw new Error(`Saldi tiene i movimenti dal ${oldest}: un movimento più vecchio non si vedrebbe.`);
        const kind = (str(args.tipo) as Kind | undefined) ?? classify(amount, party, null, new Set());
        if ((kind === "out" || kind === "invest") && amount > 0) throw new Error(`Con tipo ${kind} l'importo va col segno meno`);
        if (kind === "in" && amount < 0) throw new Error("Con tipo in l'importo va col segno più");
        const rawCat = str(args.categoria);
        if (rawCat && !isCategory(rawCat)) throw new Error(`Categoria sconosciuta "${rawCat}". Categorie: ${catKeys()}.`);
        if (rawCat && kind !== "out") throw new Error("La categoria vale solo per le spese (tipo out)");

        // Il conto: solo quelli manuali; i conti collegati hanno già i loro movimenti dalla banca
        const rawAccount = str(args.conto);
        let acc: ManualAccount | null = null;
        if (rawAccount) {
          const accounts = await listManualAccounts();
          acc = findManual(accounts, rawAccount);
          if (!acc) {
            const o = await ctx.overview();
            const q = rawAccount.toLowerCase();
            const bank = o.banks.some((b) => b.bank.toLowerCase().includes(q) || b.accounts.some((a) => a.label.toLowerCase().includes(q) || a.nick?.toLowerCase().includes(q)));
            if (bank) throw new Error(`"${rawAccount}" è un conto collegato: i suoi movimenti arrivano dalla banca, non si scrivono a mano.`);
            throw new Error(`Conto manuale "${rawAccount}" non trovato. Conti manuali: ${accounts.map((a) => `${a.name} (${a.id})`).join(", ") || "nessuno"}; oppure ometti \`conto\`.`);
          }
        }
        const updateBalance = !!acc && args.aggiorna_saldo !== "no";

        const { move: m, balance: saldo, category: categoria, trip } = await addManualMove(
          { date, amount, party, kind, account: acc, updateBalance, note: str(args.nota), category: rawCat as CategoryKey | undefined, twice: args.doppio === "si" },
          async () => catOptsOf(await ctx.overview()),
        ).catch((e: unknown) => {
          if (e instanceof SameMoveError) throw new Error(`C'è già un movimento uguale (id ${e.id}): se è davvero un altro, ripeti con \`doppio\` = si.`);
          throw e;
        });
        return {
          fatto: "movimento aggiunto",
          ...moveOut(m),
          conto: m.account,
          tipo: m.kind,
          categoria,
          saldo_aggiornato: saldo,
          etichettato_col_viaggio: trip,
          nota: rawCat && !partyKey(party) ? "Categoria non salvata: non riesco a riconoscere la controparte (usa un nome, non solo numeri)." : "Per toglierlo: `elimina_movimento` con questo id.",
        };
      },
    },
    {
      name: "elimina_movimento",
      title: "Elimina un movimento scritto a mano",
      write: "delete",
      description:
        "Toglie un movimento aggiunto a mano (id che comincia con man:, da `movimenti` o da `aggiungi_movimento`). Se insieme era cambiato il saldo di un conto manuale, lo rimette com'era, a meno di `ripristina_saldo` = no. I movimenti letti dalle banche non si eliminano: per toglierli dai conti si usa l'etichetta Storno.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "string", description: "id del movimento (man:…)" },
          ripristina_saldo: { type: "string", description: "si (default) o no", enum: ["si", "no"] },
        },
        required: ["id"],
        additionalProperties: false,
      },
      run: async (args) => {
        const id = String(args.id);
        if (!isManualId(id)) throw new Error("Questo movimento viene da una banca e non si elimina: per toglierlo dai conti etichettalo Storno con `etichetta_movimento`.");
        const m = await getManualMove(id);
        if (!m) throw new Error("Movimento non trovato: prendi l'id da `movimenti`.");
        await removeManualMove(m.id);
        let saldo: { conto: string; prima: number; adesso: number } | null = null;
        if (m.balanceOf && args.ripristina_saldo !== "no") {
          const acc = await getManualAccount(m.balanceOf);
          if (acc) {
            const after = r2(acc.amount - m.amount);
            await saveManualAccount({ ...acc, amount: after, updatedAt: new Date().toISOString() });
            saldo = { conto: acc.name, prima: r2(acc.amount), adesso: after };
          }
        }
        return { fatto: "movimento eliminato", ...moveOut(m), conto: m.account, saldo_ripristinato: saldo };
      },
    },
    {
      name: "etichetta_movimento",
      title: "Etichetta un movimento",
      write: "change",
      description:
        "Aggiunge o toglie un'etichetta (es. \"Lisbona 2026\", \"Regali\", \"Storno\") a un movimento. Se esiste già un'etichetta con lo stesso nome a meno di maiuscole, si usa quella. L'id del movimento viene da `movimenti`.",
      inputSchema: {
        type: "object",
        properties: {
          movimento: { type: "string", description: "id del movimento (da `movimenti`)" },
          etichetta: { type: "string", description: "Nome dell'etichetta" },
          azione: { type: "string", description: "aggiungi (default) o togli", enum: ["aggiungi", "togli"] },
        },
        required: ["movimento", "etichetta"],
        additionalProperties: false,
      },
      run: async (args) => {
        const m = await ctx.move(args.movimento);
        const tag = str(args.etichetta) ?? "";
        if (args.azione === "togli") {
          const has = (resolveTags([m], await loadTagStore()).get(m.id) ?? []).some((t) => sameTag(t, tag));
          if (!has) throw new Error(`Il movimento non ha l'etichetta "${tag}"`);
          await removeTag(m.id, tag);
        } else await addTag(m, tag);
        const tags = resolveTags([m], await loadTagStore()).get(m.id) ?? [];
        return { fatto: args.azione === "togli" ? "etichetta tolta" : "etichetta aggiunta", movimento: moveOut(m), etichette: tags };
      },
    },
    {
      name: "categoria_controparte",
      title: "Cambia la categoria di una controparte",
      write: "change",
      description:
        "Sposta in un'altra categoria di spesa tutte le spese a una controparte (passate e future), partendo da un suo movimento: come la correzione della categoria nel sito. `auto` torna alla categoria automatica.",
      inputSchema: {
        type: "object",
        properties: {
          movimento: { type: "string", description: "id di un movimento di quella controparte (da `movimenti`)" },
          categoria: { type: "string", description: "Chiave della categoria (spesa, ristoranti, trasporti, casa, abbonamenti, salute, shopping, rate, banca, altro, o una personalizzata x_…) oppure auto" },
        },
        required: ["movimento", "categoria"],
        additionalProperties: false,
      },
      run: async (args) => {
        await listCustomCategories();
        const m = await ctx.move(args.movimento);
        const key = str(args.categoria) ?? "";
        if (key !== "auto" && !isCategory(key)) throw new Error(`Categoria sconosciuta "${key}". Categorie: ${catKeys()}, auto.`);
        const pk = partyKey(m.party);
        if (!pk) throw new Error("Non riesco a riconoscere questa controparte: cambia la categoria dal sito, in Movimenti.");
        const auto = autoCategory(m, catOptsOf(await ctx.overview()));
        const chosen = key === "auto" ? auto : (key as CategoryKey);
        // Se torna quella automatica, la correzione non serve più
        await setCatRule(pk, chosen === auto ? null : chosen);
        return { fatto: "categoria cambiata", controparte: displayParty(m.party), categoria: CATEGORIES[chosen].label, automatica: chosen === auto, nota: "Vale per tutte le spese a questa controparte, anche le prossime." };
      },
    },
    {
      name: "aggiorna_conto_manuale",
      title: "Aggiorna il saldo di un conto manuale",
      write: "change",
      description: "Scrive il saldo di oggi di un conto inserito a mano (contanti, libretto, conto non collegato). L'id viene da `conti` (`conti_manuali`). I conti letti dalle banche non si cambiano qui.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "string", description: "id del conto manuale (da `conti`)" },
          saldo: { type: "number", description: "Il saldo nuovo, nella valuta del conto" },
        },
        required: ["id", "saldo"],
        additionalProperties: false,
      },
      run: async (args) => {
        const acc = await getManualAccount(String(args.id));
        if (!acc) throw new Error("Conto manuale non trovato: prendi l'id da `conti`.");
        const saldo = r2(num(args.saldo)!);
        await saveManualAccount({ ...acc, amount: saldo, updatedAt: new Date().toISOString(), countedAt: new Date().toISOString() });
        return { fatto: "saldo aggiornato", conto: acc.name, valuta: acc.currency, prima: r2(acc.amount), adesso: saldo };
      },
    },
    {
      name: "salva_scadenza",
      title: "Aggiungi o modifica una scadenza",
      write: "change",
      description:
        "Crea una scadenza (bollo, assicurazione, revisione, tasse, disdetta di una prova…) o, con `id`, ne cambia una esistente: i campi non passati restano com'erano. Con `importo` e `categoria` diventa una spesa programmata, che entra nella previsione di fine mese e nel budget. Il promemoria arriva su Telegram `promemoria_giorni` prima.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "string", description: "Per modificare: id della scadenza (da `scadenze`, `inserite_dall_utente`). Assente = nuova" },
          cosa: { type: "string", description: "Cosa scade, es. Bollo auto" },
          data: { type: "string", description: "Data YYYY-MM-DD", pattern: DATE },
          importo: { type: "number", description: "Importo in euro (facoltativo)", minimum: 0 },
          ripetizione: { type: "string", description: "none (una volta), monthly o yearly", enum: ["none", "monthly", "yearly"] },
          ogni_anni: { type: "integer", description: "Con yearly: ogni quanti anni (es. 2 per la revisione), default 1", minimum: 1, maximum: 20 },
          promemoria_giorni: { type: "integer", description: "Quanti giorni prima avvisare (default 7)", minimum: 0, maximum: MAX_REMIND_DAYS },
          categoria: { type: "string", description: "Categoria di spesa, per farne una spesa programmata (serve l'importo); \"nessuna\" per toglierla" },
          nota: { type: "string", description: "Nota (facoltativa)" },
        },
        additionalProperties: false,
      },
      run: async (args) => {
        await listCustomCategories();
        const id = str(args.id);
        const old = id ? await getDeadline(id) : null;
        if (id && !old) throw new Error("Scadenza non trovata: prendi l'id da `scadenze`.");
        const name = (str(args.cosa) ?? old?.name ?? "").slice(0, 80);
        const date = str(args.data) ?? old?.date ?? "";
        const amount = args.importo !== undefined ? (num(args.importo) ?? null) : (old?.amount ?? null);
        const repeat = (str(args.ripetizione) ?? old?.repeat ?? "none") as Repeat;
        const years = num(args.ogni_anni) ?? old?.years ?? 1;
        const remindDays = num(args.promemoria_giorni) ?? old?.remindDays ?? 7;
        const rawCat = str(args.categoria);
        const category = rawCat === "nessuna" ? null : rawCat !== undefined ? rawCat : (old?.category ?? null);
        const note = args.nota !== undefined ? (str(args.nota)?.slice(0, 200) || null) : (old?.note ?? null);
        if (!name) throw new Error("Scrivi cosa scade (`cosa`)");
        if (!validDate(date)) throw new Error("Data non valida (`data`, YYYY-MM-DD)");
        if (category && !isCategory(category)) throw new Error(`Categoria sconosciuta "${category}". Categorie: ${catKeys()}.`);
        if (category && (amount === null || amount <= 0)) throw new Error("Una spesa programmata ha bisogno dell'importo");
        const d: Deadline = {
          id: old?.id ?? crypto.randomUUID(),
          name,
          date,
          amount: amount === null ? null : r2(amount),
          repeat,
          remindDays,
          note,
          updatedAt: new Date().toISOString(),
          ...(repeat === "yearly" && years > 1 ? { years } : {}),
          ...(category ? { category: category as CategoryKey } : {}),
        };
        await saveDeadline(d);
        return { fatto: old ? "scadenza modificata" : "scadenza aggiunta", id: d.id, cosa: d.name, data: d.date, importo: d.amount, ripetizione: d.repeat, ogni_anni: d.years ?? 1, promemoria_giorni: d.remindDays, categoria: d.category ? CATEGORIES[d.category].label : null };
      },
    },
    {
      name: "chiudi_scadenza",
      title: "Segna fatta o elimina una scadenza",
      write: "delete",
      description: "`fatta`: la scadenza passa alla prossima ricorrenza (se si ripete) o sparisce (se era singola). `elimina`: la toglie del tutto. L'id viene da `scadenze`.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "string", description: "id della scadenza (da `scadenze`)" },
          azione: { type: "string", description: "fatta o elimina", enum: ["fatta", "elimina"] },
        },
        required: ["id", "azione"],
        additionalProperties: false,
      },
      run: async (args) => {
        const d = await getDeadline(String(args.id));
        if (!d) throw new Error("Scadenza non trovata: prendi l'id da `scadenze`.");
        if (args.azione === "elimina") {
          await removeDeadline(d.id);
          return { fatto: "scadenza eliminata", cosa: d.name };
        }
        const next = afterDone(d, todayRome());
        if (next) await saveDeadline({ ...d, date: next, updatedAt: new Date().toISOString() });
        else await removeDeadline(d.id);
        return { fatto: "scadenza segnata come fatta", cosa: d.name, prossima: next };
      },
    },
    {
      name: "chiudi_spesa_fissa",
      title: "Chiudi una spesa fissa",
      write: "change",
      description:
        "Toglie una spesa da abbonamenti, budget e previsioni. `chiusa`: non parte più (disdetta o passata all'annuale; se addebita ancora torna da sola). `non_fissa`: non è una spesa fissa. `riapri`: la rimette. Non disdice niente presso il fornitore. `controparte` e `importo` vengono da `spese_ricorrenti`; l'importo serve se la stessa controparte ha più spese.",
      inputSchema: {
        type: "object",
        properties: {
          controparte: { type: "string", description: "Nome come in `spese_ricorrenti` (o in `tolte_dall_elenco` per riaprire)" },
          importo: { type: "number", description: "Importo della spesa, per distinguerla da altre della stessa controparte", minimum: 0 },
          azione: { type: "string", description: "chiusa, non_fissa o riapri", enum: ["chiusa", "non_fissa", "riapri"] },
        },
        required: ["controparte", "azione"],
        additionalProperties: false,
      },
      run: async (args) => {
        const wanted = partyKey(str(args.controparte) ?? "");
        const amount = num(args.importo);
        const same = (party: string, value?: number) => !!wanted && (partyKey(party) === wanted || partyKey(displayParty(party)) === wanted) && (amount === undefined || value === undefined || Math.abs(value - amount) < 0.01);
        if (args.azione === "riapri") {
          const hits = Object.entries(await listSubMarks()).filter(([k, m]) => /^(chiuso|escluso)\|/.test(k) && same(m.party ?? "", m.amount));
          if (!hits.length) throw new Error("Nessuna spesa chiusa con quel nome: guarda `tolte_dall_elenco` in `spese_ricorrenti`.");
          if (hits.length > 1) throw new Error("Più spese chiuse con quel nome: indica anche `importo`.");
          await setSubMark(hits[0][0], null);
          return { fatto: "spesa fissa rimessa in elenco", controparte: displayParty(hits[0][1].party ?? "") };
        }
        const o = await ctx.overview();
        await listCustomCategories();
        const hits = subscriptions(o.moves, todayRome(), catOptsOf(o)).items.filter((x) => same(x.party, x.amount));
        if (!hits.length) throw new Error("Spesa fissa non trovata: prendi nome e importo da `spese_ricorrenti`.");
        if (hits.length > 1) throw new Error(`Più spese con quel nome: indica \`importo\` (${hits.map((x) => r2(x.amount)).join(", ")}).`);
        const [x] = hits;
        const status = args.azione === "chiusa" ? "chiuso" : "escluso";
        await setSubMark(closedKey(x, status), { status, remindDays: 0, at: new Date().toISOString(), party: x.party.slice(0, 120), ...(status === "chiuso" ? { amount: x.amount } : {}) });
        return { fatto: status === "chiuso" ? "spesa fissa chiusa" : "tolta dalle spese fisse", controparte: displayParty(x.party), importo: r2(x.amount) };
      },
    },
    {
      name: "salva_obiettivo",
      title: "Aggiungi o modifica un obiettivo di risparmio",
      write: "change",
      description:
        "Crea un obiettivo di risparmio o, con `id`, ne cambia uno esistente (i campi non passati restano com'erano). `fonte` dice da dove si legge quanto c'è già: manuale (scritto in `messo_da_parte`), liquidita, patrimonio o conto:<id> (id del conto da `conti`, per esempio il conto deposito).",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "string", description: "Per modificare: id dell'obiettivo (da `obiettivi`). Assente = nuovo" },
          nome: { type: "string", description: "Nome, es. Fondo emergenza" },
          traguardo: { type: "number", description: "Quanto vuoi mettere da parte, in euro", minimum: 0.01 },
          entro: { type: "string", description: "Mese della scadenza YYYY-MM (facoltativo); \"nessuna\" per toglierla" },
          fonte: { type: "string", description: "manuale (default), liquidita, patrimonio o conto:<id>" },
          messo_da_parte: { type: "number", description: "Con fonte manuale: quanto hai già messo da parte", minimum: 0 },
          al_mese: { type: "number", description: "Quanto pensi di metterci al mese (0 = usa il risparmio medio)", minimum: 0 },
          nota: { type: "string", description: "Nota (facoltativa)" },
        },
        additionalProperties: false,
      },
      run: async (args) => {
        const id = str(args.id);
        const old = id ? await getGoal(id) : null;
        if (id && !old) throw new Error("Obiettivo non trovato: prendi l'id da `obiettivi`.");
        const name = (str(args.nome) ?? old?.name ?? "").slice(0, 80);
        const target = num(args.traguardo) ?? old?.target;
        const rawDeadline = str(args.entro);
        const deadline = rawDeadline === "nessuna" ? null : (rawDeadline ?? old?.deadline ?? null);
        const rawLink = str(args.fonte);
        const link = rawLink !== undefined ? parseLink(rawLink) : (old?.link ?? { kind: "manual" as const });
        if (!name) throw new Error("Scrivi il nome dell'obiettivo (`nome`)");
        if (!target || target <= 0) throw new Error("Scrivi il traguardo (`traguardo`)");
        if (deadline && !new RegExp(MONTH).test(deadline)) throw new Error("Mese della scadenza non valido (`entro`, YYYY-MM)");
        if (!link) throw new Error("Fonte non valida: manuale, liquidita, patrimonio o conto:<id>");
        let account: string | null = null;
        if (link.kind === "account") {
          // Conti in euro letti dalle banche (uid) o scritti a mano (id, salvato come "m:<id>")
          const accounts = goalAccounts(await ctx.overview());
          const found = accounts.find((a) => a.id === link.id) ?? accounts.find((a) => a.id === `m:${link.id}`);
          if (!found) throw new Error("Conto non trovato: prendi l'id da `conti` (solo conti in euro).");
          link.id = found.id;
          account = found.name;
        }
        const monthly = args.al_mese !== undefined ? num(args.al_mese) || null : (old?.monthly ?? null);
        const g = {
          id: old?.id ?? crypto.randomUUID(),
          name,
          target: r2(target),
          deadline,
          link,
          saved: num(args.messo_da_parte) ?? old?.saved ?? 0,
          monthly,
          note: args.nota !== undefined ? (str(args.nota)?.slice(0, 200) || null) : (old?.note ?? null),
          updatedAt: new Date().toISOString(),
        };
        await saveGoal(g);
        return { fatto: old ? "obiettivo modificato" : "obiettivo aggiunto", id: g.id, nome: g.name, traguardo: g.target, entro: g.deadline, fonte: g.link.kind === "account" ? `conto: ${account ?? "collegato"}` : { manual: "manuale", cash: "liquidita", net: "patrimonio" }[g.link.kind], messo_da_parte: g.link.kind === "manual" ? g.saved : undefined, al_mese: g.monthly, nota: "I numeri aggiornati (quanto manca, quando ci arrivi) sono in `obiettivi`." };
      },
    },
    {
      name: "elimina_obiettivo",
      title: "Elimina un obiettivo di risparmio",
      write: "delete",
      description: "Toglie un obiettivo di risparmio. L'id viene da `obiettivi`.",
      inputSchema: {
        type: "object",
        properties: { id: { type: "string", description: "id dell'obiettivo (da `obiettivi`)" } },
        required: ["id"],
        additionalProperties: false,
      },
      run: async (args) => {
        const g = await getGoal(String(args.id));
        if (!g) throw new Error("Obiettivo non trovato: prendi l'id da `obiettivi`.");
        await removeGoal(g.id);
        return { fatto: "obiettivo eliminato", nome: g.name };
      },
    },
    {
      name: "registra_credito",
      title: "Registra soldi anticipati per qualcuno",
      write: "change",
      description:
        "Segna che hai anticipato dei soldi per una persona (o che ti deve una parte di una spesa): da una spesa (`movimento`, l'importo di default è tutta la spesa) o a mano (`importo` e `data`). Saldi riconosce poi da solo i bonifici di restituzione dal nome. Si vede in `crediti_persone`.",
      inputSchema: {
        type: "object",
        properties: {
          persona: { type: "string", description: "Chi ti deve i soldi" },
          importo: { type: "number", description: "Quanto ti deve (default: tutta la spesa del movimento)", minimum: 0.01 },
          movimento: { type: "string", description: "id della spesa da cui nasce (da `movimenti`, facoltativo)" },
          data: { type: "string", description: "Senza movimento: quando hai anticipato, YYYY-MM-DD (default oggi)", pattern: DATE },
          nota: { type: "string", description: "Nota (facoltativa)" },
        },
        required: ["persona"],
        additionalProperties: false,
      },
      run: async (args) => {
        const person = str(args.persona);
        if (!person) throw new Error("Scrivi per chi l'hai anticipata (`persona`)");
        const m = args.movimento !== undefined ? await ctx.move(args.movimento) : null;
        const amount = num(args.importo) ?? null;
        if (!m && amount === null) throw new Error("Scrivi l'importo, o passa il `movimento` da cui nasce");
        if (m && m.amount >= 0) throw new Error("Il movimento non è una spesa");
        const date = str(args.data);
        if (date && !validDate(date)) throw new Error("Data non valida (YYYY-MM-DD)");
        const c = newCredit(person, amount, m, date ?? todayRome(), str(args.nota) ?? null);
        await saveCredit(c);
        return { fatto: "credito registrato", id: c.id, persona: c.person, importo: c.amount, data: c.date, spesa: m ? displayParty(m.party) : null };
      },
    },
    {
      name: "aggiorna_credito",
      title: "Rimborso, chiusura o eliminazione di un credito",
      write: "delete",
      description:
        "Su un credito verso una persona (id da `crediti_persone`): `rimborso` registra una restituzione a mano (contanti, app…, anche parziale, con `importo`); `chiudi` lo segna come restituito; `riapri` lo riapre; `elimina` lo toglie.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "string", description: "id del credito (da `crediti_persone`)" },
          azione: { type: "string", description: "rimborso, chiudi, riapri o elimina", enum: ["rimborso", "chiudi", "riapri", "elimina"] },
          importo: { type: "number", description: "Con rimborso: quanto ti ha restituito", minimum: 0.01 },
          data: { type: "string", description: "Con rimborso: quando, YYYY-MM-DD (default oggi)", pattern: DATE },
          come: { type: "string", description: "Con rimborso: contanti (default), app o altro", enum: ["contanti", "app", "altro"] },
          nota: { type: "string", description: "Con rimborso: nota (facoltativa)" },
        },
        required: ["id", "azione"],
        additionalProperties: false,
      },
      run: async (args) => {
        const c = await getCredit(String(args.id));
        if (!c) throw new Error("Credito non trovato: prendi l'id da `crediti_persone`.");
        switch (args.azione) {
          case "rimborso": {
            const amount = num(args.importo);
            if (!amount) throw new Error("Scrivi quanto ti ha restituito (`importo`)");
            const date = str(args.data);
            if (date && !validDate(date)) throw new Error("Data non valida (YYYY-MM-DD)");
            const p: CreditPayment = { date: date ?? todayRome(), amount: r2(amount), how: (str(args.come) ?? "contanti") as CreditPayment["how"], note: str(args.nota)?.slice(0, 140) || null };
            await saveCredit({ ...c, payments: [...(c.payments ?? []), p] });
            return { fatto: "rimborso registrato", persona: c.person, credito: c.amount, rimborso: p.amount, data: p.date, come: p.how };
          }
          case "chiudi":
          case "riapri":
            await saveCredit({ ...c, closed: args.azione === "chiudi" ? { date: todayRome(), how: "manual" } : null });
            return { fatto: args.azione === "chiudi" ? "credito chiuso" : "credito riaperto", persona: c.person, importo: c.amount };
          default:
            await removeCredit(c.id);
            return { fatto: "credito eliminato", persona: c.person, importo: c.amount };
        }
      },
    },
    {
      name: "imposta_tetto_budget",
      title: "Imposta il tetto di spesa di una categoria",
      write: "change",
      description: "Cambia il tetto di spesa mensile di una categoria nel Budget (0 lo toglie), oppure, con categoria `risparmio`, l'obiettivo di risparmio mensile. Gli altri tetti restano com'erano.",
      inputSchema: {
        type: "object",
        properties: {
          categoria: { type: "string", description: "Chiave della categoria (spesa, ristoranti, trasporti, casa, abbonamenti, salute, shopping, rate, banca, altro, o personalizzata x_…) oppure risparmio" },
          importo: { type: "number", description: "Euro al mese; 0 = nessun tetto", minimum: 0 },
        },
        required: ["categoria", "importo"],
        additionalProperties: false,
      },
      run: async (args) => {
        await listCustomCategories();
        const key = str(args.categoria) ?? "";
        const value = r2(num(args.importo)!);
        const b = await getBudget();
        if (key === "risparmio") {
          await saveBudget({ ...b, goal: value || null });
          return { fatto: value ? "obiettivo di risparmio impostato" : "obiettivo di risparmio tolto", prima: b.goal, adesso: value || null };
        }
        if (!isCategory(key)) throw new Error(`Categoria sconosciuta "${key}". Categorie: ${catKeys()}, risparmio.`);
        const limits = { ...b.limits };
        const before = limits[key] ?? null;
        if (value) limits[key] = value;
        else delete limits[key];
        await saveBudget({ ...b, limits, glide: keepGlide(b, limits) });
        return { fatto: value ? "tetto impostato" : "tetto tolto", categoria: CATEGORIES[key].label, prima: before, adesso: value || null };
      },
    },
    {
      name: "viaggio",
      title: "Modalità viaggio",
      write: "change",
      description: "`inizia` (con `nome`, es. Lisbona 2026): da oggi ogni spesa prende l'etichetta del viaggio, anche quelle di oggi già lette, e la sera arriva il conto su Telegram. `fine`: chiude il viaggio oggi.",
      inputSchema: {
        type: "object",
        properties: {
          azione: { type: "string", description: "inizia o fine", enum: ["inizia", "fine"] },
          nome: { type: "string", description: "Con inizia: nome del viaggio, che diventa l'etichetta" },
        },
        required: ["azione"],
        additionalProperties: false,
      },
      run: async (args) => {
        const today = todayRome();
        if (args.azione === "fine") {
          const t = await endTrip(today);
          if (!t) throw new Error("Nessun viaggio in corso");
          return { fatto: "viaggio chiuso", nome: t.name, dal: t.since, al: t.until };
        }
        const t = await startTrip(str(args.nome) ?? "", today);
        const o = await ctx.overview();
        const n = await tagTripSpends(o.rawMoves ?? o.moves, today).catch(() => 0);
        return { fatto: "viaggio iniziato", nome: t.name, dal: t.since, spese_di_oggi_etichettate: n };
      },
    },
  ];
}
