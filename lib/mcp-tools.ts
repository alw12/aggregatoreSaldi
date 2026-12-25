import "server-only";
import { catOptsOf } from "./categories";
import type { Tool } from "./mcp";
import { loadOverview, changeSince, type Overview } from "./overview";
import { todayRome } from "./history";
import { computeAlerts } from "./alerts";
import { findOddities, microCfg } from "./anomalies";
import { CATEGORIES, categorize, isCategory, spendingByCategory, type CategoryKey, type CatOpts } from "./categories";
import { budgetLines, forecastMonth, recurringDue, recurringSaving, recurringSpending, displayParty } from "./budget";
import { overviewRunway } from "./runway-funds";
import { monthReport, reportMonths } from "./report";
import { averageMonth, monthlyFlows, type Kind, type Movement } from "./flows";
import { byAssetClass, byInstrument } from "./portfolio";
import { payoff } from "./finance";
import { loadInflation, wealthImpact } from "./inflation";
import { deductionYears, listDeductions } from "./deductions-store";
import { summarizeDeductions } from "./deductions";
import { getCarSettings } from "./car-store";
import { nextInstallment, nextSalary, type NextPay } from "./next-pay";
import { EMPTY_CAR, carCost, guessCarLoan } from "./car";
import { periodEnd, periodOf, periodStart, type PeriodCfg } from "./period";
import { monthsUntil } from "./pension-calc";
import { publicPensionNet } from "./pension-tax";
import { listPayslips } from "./payslip-store";
import { employerPension, grossLooksDoubled, pensionInflow, usualNet } from "./payslip";
import { subscriptions } from "./subscriptions";
import { calendarFor, listDeadlines } from "./deadline-store";
import { getForecastSettings } from "./forecast-store";
import { fundOf, loadYearPlan, spendableOf } from "./year-store";
import { daysUntil, isSaving, repeatLabel } from "./deadlines";
import { goalAccounts, goalCurrent, listGoals } from "./goal-store";
import { goalProgress } from "./goals";
import { INFLATION, PAYOUT_YEARS, projectPension, retirementMonth } from "./pension-projection";
import { fundPayoutTax } from "./pension-tax";
import { getPensionSettings } from "./pension";
import { compareAlternatives, compareSentence, debtFigures, loanCosts, loanStatus, simulatePrepayment, type Simulation } from "./loan";
import { getAlternatives } from "./debts";
import { bankCosts } from "./bank-costs";
import { loadTags } from "./tag-store";
import { reversals } from "./analysis";
import { listCredits } from "./credit-store";
import { creditStatuses, ledgerByPerson } from "./credits";
import { getWeights, healthHistory, healthInput } from "./health-store";
import { healthScore } from "./health";
import { getMealSettings, listMealUses, listSavings, listSubMarks } from "./extras-store";
import { mealWallet } from "./meal-wallet";
import { savingsSummary } from "./savings-log";
import { SUB_STATUS_LABELS, subMarkKey } from "./sub-reminders";
import { plannedInPeriod } from "./planned";
import { overviewPeriod } from "./pay-period";

/**
 * Gli strumenti di lettura del connettore di Claude (quelli che scrivono sono in mcp-write-tools.ts): solo dati già salvati (mai una lettura dalle
 * banche), importi in EUR arrotondati al centesimo, date YYYY-MM-DD, IBAN mascherati.
 */

const r2 = (n: number) => Math.round(n * 100) / 100;
const r2n = (n: number | null | undefined) => (n === null || n === undefined ? null : r2(n));
const maskIban = (iban?: string) => (iban ? `${iban.slice(0, 4)}…${iban.slice(-4)}` : null);
const DATE = "^\\d{4}-\\d{2}-\\d{2}$";
const MONTH = "^\\d{4}-\\d{2}$";
const CAT_KEYS = Object.keys(CATEGORIES) as CategoryKey[];
const catLabel = (k: CategoryKey) => CATEGORIES[k].label;
const shift = (iso: string, days: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

const NO_PSU = { "Psu-Ip-Address": "127.0.0.1" };

/** I dati di una richiesta: la panoramica si carica una volta sola anche se servono più strumenti. */
function context() {
  let o: Promise<Overview> | null = null;
  const overview = () => (o ??= loadOverview(NO_PSU, { cacheOnly: true }));
  const catOpts = async (): Promise<CatOpts> => {
    const ov = await overview();
    return catOptsOf(ov);
  };
  const period = async (): Promise<PeriodCfg> => overviewPeriod(await overview());
  return { overview, catOpts, period, today: todayRome() };
}

/** Quanto indietro arrivano i movimenti salvati: le banche PSD2 danno 90-120 giorni, l'archivio di Saldi fino a 13 mesi. */
function coverage(moves: Movement[]) {
  if (!moves.length) return { dal: null, al: null, nota: "Nessun movimento salvato: apri Movimenti su Saldi per leggerli dalle banche." };
  return { dal: moves.at(-1)!.date, al: moves[0].date, nota: "Le banche danno gli ultimi 90-120 giorni; i movimenti più vecchi vengono dall'archivio di Saldi, che li tiene da quando sono stati letti la prima volta (fino a 13 mesi indietro)." };
}

function period(args: Record<string, unknown>, today: string, p: PeriodCfg) {
  const al = typeof args.al === "string" ? args.al : today;
  const dal = typeof args.dal === "string" ? args.dal : periodStart(periodOf(today, p), p);
  if (dal > al) throw new Error(`"dal" (${dal}) è dopo "al" (${al})`);
  return { dal, al };
}

export function buildTools(): Tool[] {
  const ctx = context();

  return [
    {
      name: "riepilogo",
      title: "Riepilogo del patrimonio",
      description:
        "Patrimonio netto e sue parti (liquidità, investimenti, buoni, carte, debiti, beni, fondo pensione), quanto si può spendere fino allo stipendio (`puoi_spendere`; `emergenze` null = conto non scelto, quindi non tolto), variazione a 7 e 30 giorni, mesi di autonomia (sul conto emergenze, se scelto in Budget, altrimenti su tutta la liquidità), avvisi attivi, fra quanti giorni arrivano lo stipendio e la rata dell'auto (`prossimi_pagamenti`, stimati dai pagamenti passati e spostati al giorno lavorativo) e quando sono stati letti i conti. Il punto di partenza per qualsiasi domanda sui soldi.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      run: async () => {
        const o = await ctx.overview();
        const t = o.totals;
        const w = changeSince(o.days, 7);
        const m = changeSince(o.days, 30);
        const rw = overviewRunway(o, ctx.today, await ctx.period());
        const spend = spendableOf(o, await listDeadlines().catch(() => []), ctx.today);
        const car = await getCarSettings().catch(() => null);
        const carLoan = (car ? o.debts.find((d) => d.id === car.loanId) : guessCarLoan(o.debts)) ?? null;
        const pay = (p: NextPay | null) => (p ? { data: p.date, tra_giorni: p.days, ultimo_importo: p.amount === null ? null : r2(p.amount), giorno_abituale: p.day } : null);
        return {
          oggi: ctx.today,
          prossimi_pagamenti: {
            stipendio: pay(nextSalary(o.rawMoves ?? o.moves, ctx.today)),
            rata_auto: carLoan?.installment && carLoan.amount > 0 ? pay(nextInstallment(o.rawMoves ?? o.moves, carLoan.installment, ctx.today, carLoan.name)) : null,
          },
          patrimonio_netto: r2(t.net),
          patrimonio_con_beni: r2(t.netWithBeni),
          liquidita: r2(t.cash),
          soldi_liquidi: { totale: r2(t.liquid), sui_conti: r2(t.cash), in_buoni_postali: r2(t.bonds) },
          investimenti: { totale: r2(t.invested), etf_crypto: r2(t.holdings), buoni_postali: r2(t.bonds), guadagno_noto: r2n(t.holdingsGain), costo_noto: r2n(t.holdingsCost) },
          // Liquidità meno carte, conto emergenze, impegni prima dello stipendio e parte maturata delle spese annuali
          puoi_spendere: spend ? { importo: r2(spend.amount), al_giorno: r2n(spend.perDay), fino_al: spend.until, fino_allo_stipendio: spend.payday, tolti: { carte: r2(spend.cards), emergenze: r2n(spend.emergency), impegni: r2(spend.commitments), spese_annuali: r2(spend.fund) } } : null,
          carte_da_addebitare: r2(t.cards),
          debiti: r2(t.debts),
          // Ricariche già sulla carta e non ancora addebitate (tolte dalla liquidità), acquisti addebitati e non ancora in portafoglio (aggiunti)
          in_transito: { ricariche: (o.transit?.cash ?? []).map((x) => ({ data: x.date, importo: r2(x.amount), da: x.from, a: x.to })), investimenti: (o.transit?.invest ?? []).map((x) => ({ data: x.date, importo: r2(x.amount), da: x.from })) },
          patrimonio_provvisorio: o.bonds.some((b) => b.looksLikeMaturity),
          beni: r2(t.beni),
          fondo_pensione: r2(t.pension),
          altre_valute: o.otherCurrencies.map(([valuta, importo]) => ({ valuta, importo: r2(importo) })),
          variazione_7_giorni: w ? { importo: r2(w.delta), dal: w.from } : null,
          variazione_30_giorni: m ? { importo: r2(m.delta), dal: m.from } : null,
          mesi_di_autonomia: rw ? { mesi: Math.round(rw.months * 10) / 10, spesa_media_mensile: r2(rw.monthly), soldi_disponibili: r2(rw.available), calcolata_su: rw.account ? `conto ${rw.account.label}` : "tutta la liquidità meno le carte", mesi_usati: rw.basis } : null,
          avvisi: computeAlerts(o, ctx.today).map((a) => ({ livello: a.level, testo: a.text })),
          conti_letti: o.accountsCount,
          conti_non_letti: o.failed,
          lettura_piu_vecchia: o.oldestFetch,
          nota: "Il patrimonio netto è liquidità + investimenti − carte − debiti; i beni (auto, casa…) e il fondo pensione sono a parte. I buoni postali sono investiti ma liquidi (si rimborsano quando si vuole): stanno in soldi_liquidi e anche in investimenti, da non sommare due volte. I mesi di autonomia contano solo i conti.",
        };
      },
    },
    {
      name: "conti",
      title: "Conti e saldi",
      description: "Saldo di ogni conto bancario collegato (con data di lettura e scadenza del consenso PSD2) e dei conti inseriti a mano.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      run: async () => {
        const o = await ctx.overview();
        return {
          banche: o.banks.map((b) => ({
            banca: b.bank,
            letto: b.fetchedAt,
            consenso_scaduto: b.expired,
            giorni_al_rinnovo_consenso: b.daysLeft,
            conti: b.accounts.map((a) => ({
              id: a.uid,
              nome: a.nick ?? a.label,
              nome_banca: a.label,
              iban: maskIban(a.iban),
              valuta: a.currency,
              saldo: r2n(a.amount),
              errore: a.error ?? null,
              saldo_manuale_del: a.manualAt ?? null,
              saldo_letto_dalla_banca: a.manualAt ? r2n(a.bankAmount ?? null) : r2n(a.amount),
              disponibile: r2n(a.pair?.available ?? null),
              contabile: r2n(a.pair?.booked ?? null),
              soglia_minima: a.threshold ?? null,
              banca_non_raggiungibile_dal: a.staleAt ?? null,
            })),
          })),
          conti_manuali: o.manual.map((a) => ({ id: a.id, nome: a.name, valuta: a.currency, saldo: r2(a.amount), aggiornato: a.updatedAt })),
        };
      },
    },
    {
      name: "movimenti",
      title: "Movimenti",
      description:
        "Elenco dei movimenti dei conti con filtri: periodo, categoria di spesa, tipo, testo nella controparte, conto. Importi con segno (− uscita, + entrata), come sul conto; `quota_mia` è la parte dell'utente se la spesa è divisa con altri (null se non è divisa, 0 se l'entrata è solo una restituzione), `etichette` le etichette date al movimento e `una_tantum` se è una spesa una tantum (fuori da medie e avvisi del budget), `stornato` se non conta per niente (etichetta \"Storno\" o rientro che annulla un movimento con quell'etichetta: fuori da spese, entrate, budget e report). Tipi: in = entrata, out = spesa, invest = soldi messi da parte (broker, buoni, salvadanai, bonifici a sé stessi con causale di accantonamento), internal = giroconti tra conti propri. Restituisce anche i totali del filtro.",
      inputSchema: {
        type: "object",
        properties: {
          dal: { type: "string", description: "Data iniziale YYYY-MM-DD (default: 90 giorni fa)", pattern: DATE },
          al: { type: "string", description: "Data finale YYYY-MM-DD compresa (default: oggi)", pattern: DATE },
          categoria: { type: "string", description: `Solo spese di questa categoria: ${CAT_KEYS.join(", ")} o una categoria personalizzata (chiave x_…, vedi \`spese_per_categoria\`)` },
          tipo: { type: "string", description: "in, out, invest o internal", enum: ["in", "out", "invest", "internal"] },
          cerca: { type: "string", description: "Testo da cercare nella controparte o descrizione (senza maiuscole/minuscole)" },
          conto: { type: "string", description: "Testo da cercare nel nome della banca o del conto" },
          limite: { type: "integer", description: "Quanti movimenti al massimo (default 100)", minimum: 1, maximum: 500 },
        },
        additionalProperties: false,
      },
      run: async (args) => {
        const o = await ctx.overview();
        const cat = await ctx.catOpts();
        const al = (args.al as string) ?? ctx.today;
        const dal = (args.dal as string) ?? shift(ctx.today, -90);
        const q = typeof args.cerca === "string" ? args.cerca.toLowerCase() : null;
        const acc = typeof args.conto === "string" ? args.conto.toLowerCase() : null;
        const kind = args.tipo as Kind | undefined;
        const category = args.categoria as CategoryKey | undefined;
        if (category && !isCategory(category)) throw new Error(`Categoria sconosciuta "${category}". Categorie: ${Object.keys(CATEGORIES).join(", ")}.`);
        // Importi veri della banca; accanto la quota dell'utente se la spesa è divisa
        const raw = o.rawMoves ?? o.moves;
        const adjusted = new Map(o.moves.map((m) => [m.id, m]));
        const tagged = await loadTags(raw).catch(() => new Map<string, string[]>());
        const reversed = reversals(raw, tagged);
        const found = raw.filter((m) => {
          if (m.date < dal || m.date > al) return false;
          if (kind && m.kind !== kind) return false;
          if (q && !m.party.toLowerCase().includes(q) && !displayParty(m.party).toLowerCase().includes(q)) return false;
          if (acc && !m.account.toLowerCase().includes(acc)) return false;
          if (category && (m.kind !== "out" || categorize(m, cat) !== category)) return false;
          return true;
        });
        const limit = (args.limite as number) ?? 100;
        const eur = found.filter((m) => m.currency === "EUR");
        return {
          dati_disponibili: coverage(o.moves),
          trovati: found.length,
          mostrati: Math.min(limit, found.length),
          totale_entrate: r2(eur.filter((m) => m.amount > 0).reduce((s, m) => s + m.amount, 0)),
          totale_uscite: r2(-eur.filter((m) => m.amount < 0).reduce((s, m) => s + m.amount, 0)),
          movimenti: found.slice(0, limit).map((m) => ({
            id: m.id,
            data: m.date,
            importo: r2(m.amount),
            valuta: m.currency,
            controparte: displayParty(m.party),
            descrizione: m.party,
            conto: m.account,
            tipo: m.kind,
            categoria: m.kind === "out" ? catLabel(categorize(m, cat)) : null,
            etichette: tagged.get(m.id) ?? [],
            una_tantum: !!adjusted.get(m.id)?.oneOff,
            stornato: reversed.has(m.id),
            scritto_a_mano: !!m.manual,
            quota_mia: adjusted.get(m.id)?.gross !== undefined ? r2(adjusted.get(m.id)!.amount) : adjusted.has(m.id) ? null : 0,
          })),
        };
      },
    },
    {
      name: "spese_per_categoria",
      title: "Spese per categoria",
      description:
        "Spese di un periodo divise per categoria (casa e bollette, spesa, ristoranti, trasporti, abbonamenti, salute, shopping, rate, altro), con le controparti principali e il confronto con il periodo precedente della stessa durata. `totale` e `netto` sono la quota dell'utente (le spese divise con altri contano solo per la sua parte), `lordo` quanto è uscito dal conto, `una_tantum` la parte di spese una tantum (regali, viaggi…), che conta nei totali ma non nelle medie. Default: mese in corso fino a oggi (il mese dei conti: dal 1° o dal giorno scelto in Budget, es. dal 27).",
      inputSchema: {
        type: "object",
        properties: {
          dal: { type: "string", description: "Data iniziale YYYY-MM-DD (default: primo giorno del mese dei conti)", pattern: DATE },
          al: { type: "string", description: "Data finale YYYY-MM-DD compresa (default: oggi)", pattern: DATE },
        },
        additionalProperties: false,
      },
      run: async (args) => {
        const o = await ctx.overview();
        const cat = await ctx.catOpts();
        const { dal, al } = period(args, ctx.today, await ctx.period());
        const len = daysBetween(dal, al) + 1;
        const prevAl = shift(dal, -1);
        const prevDal = shift(prevAl, -(len - 1));
        const covered = o.moves.length > 0 && o.moves.at(-1)!.date <= prevDal;
        const now = spendingByCategory(o.moves, dal, al, cat);
        const before = covered ? new Map(spendingByCategory(o.moves, prevDal, prevAl, cat).map((c) => [c.key, c.total])) : null;
        return {
          periodo: { dal, al, giorni: len },
          periodo_precedente: covered ? { dal: prevDal, al: prevAl } : null,
          totale: r2(now.reduce((s, c) => s + c.total, 0)),
          lordo: r2(now.reduce((s, c) => s + c.gross, 0)),
          netto: r2(now.reduce((s, c) => s + c.total, 0)),
          una_tantum: r2(now.reduce((s, c) => s + c.oneOff, 0)),
          totale_precedente: before ? r2([...before.values()].reduce((s, v) => s + v, 0)) : null,
          categorie: now.map((c) => {
            const parties = new Map<string, number>();
            for (const m of c.moves) parties.set(displayParty(m.party), (parties.get(displayParty(m.party)) ?? 0) - m.amount);
            return {
              categoria: c.label,
              chiave: c.key,
              totale: r2(c.total),
              lordo: r2(c.gross),
              netto: r2(c.total),
              una_tantum: r2(c.oneOff),
              movimenti: c.moves.length,
              periodo_precedente: before ? r2(before.get(c.key) ?? 0) : null,
              principali: [...parties.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([p, v]) => ({ controparte: p, totale: r2(v) })),
            };
          }),
          nota: covered ? null : "Il periodo precedente non è coperto per intero dai movimenti salvati: confronto omesso.",
        };
      },
    },
    {
      name: "budget",
      title: "Budget del mese",
      description:
        "Tetti di spesa per categoria con lo speso del mese e la spesa abituale, l'obiettivo di risparmio (quanto mettere da parte al mese), la previsione di fine mese (entrate, uscite, risparmio = messo da parte, variazione del conto = entrate − uscite − risparmio) e gli addebiti ricorrenti ancora attesi questo mese. `speso` e `netto` sono la quota dell'utente senza le spese una tantum (quelle confrontate con il tetto), `lordo` quanto è uscito dal conto in quella categoria, `una_tantum` le spese una tantum del mese, fuori dal tetto e dalla spesa abituale. `spese_programmate` sono le scadenze con importo e categoria che cadono da oggi a fine mese: sono già dentro le uscite previste e, per categoria, in `programmate`.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      run: async () => {
        const [o, deadlines] = await Promise.all([ctx.overview(), listDeadlines().catch(() => [])]);
        const cat = await ctx.catOpts();
        const p = await ctx.period();
        const planned = plannedInPeriod(deadlines, ctx.today, p);
        const f = forecastMonth(o.moves, ctx.today, p, planned);
        const due = recurringDue(recurringSpending(o.moves, ctx.today, cat), ctx.today, p);
        const mese = periodOf(ctx.today, p);
        return {
          mese,
          dal: periodStart(mese, p),
          al: periodEnd(mese, p),
          tetti: (() => {
            const gross = new Map(spendingByCategory(o.moves, periodStart(mese, p), ctx.today, cat).map((c) => [c.key, c.gross]));
            return budgetLines(o.moves, o.budget.limits, ctx.today, cat, p, planned).map((l) => ({
              categoria: l.label,
              tetto: r2(l.limit),
              speso: r2(l.spent),
              lordo: r2(gross.get(l.key) ?? 0),
              netto: r2(l.spent),
              una_tantum: r2(l.oneOff),
              percentuale: Math.round((l.spent / l.limit) * 100),
              abituale_al_mese: r2n(l.usual),
              programmate: r2(l.planned),
            }));
          })(),
          obiettivo_risparmio_mensile: r2n(o.budget.goal),
          previsione_fine_mese:
            f.basis > 0
              ? {
                  giorni_rimasti: f.daysLeft,
                  entrate: { finora: r2(f.income.sofar), previste: r2(f.income.expected) },
                  uscite: { finora: r2(f.spending.sofar), previste: r2(f.spending.expected) },
                  messo_da_parte_finora: r2(f.invested),
                  risparmio_previsto: r2(f.saved),
                  variazione_conto_prevista: r2(f.balance),
                  di_cui_spese_programmate: r2(f.planned),
                  mesi_usati_per_la_stima: f.basis,
                }
              : null,
          ricorrenti_ancora_attesi: due.map((d) => ({ controparte: displayParty(d.party), importo: r2(d.amount), previsto_il: d.next, categoria: catLabel(d.category) })),
          spese_programmate: planned.map((x) => ({ cosa: x.name, data: x.date, importo: r2(x.amount), categoria: catLabel(x.category) })),
        };
      },
    },
    {
      name: "crediti_persone",
      title: "Soldi da ricevere, per persona",
      description:
        "Registro dei crediti verso altre persone (spese anticipate o divise, per esempio con i coinquilini): per ognuno quanto ha avuto in tutto, quanto ha già restituito (bonifici riconosciuti dal nome e rimborsi registrati a mano, anche in contanti) e quanto manca, con l'elenco dei crediti aperti e la spesa da cui nascono.",
      inputSchema: {
        type: "object",
        properties: { persona: { type: "string", description: "Solo questa persona (parte del nome)" } },
        additionalProperties: false,
      },
      run: async (args) => {
        const o = await ctx.overview();
        const statuses = creditStatuses(await listCredits().catch(() => []), o.rawMoves ?? o.moves, ctx.today);
        const q = typeof args.persona === "string" ? args.persona.toLowerCase() : null;
        const keep = statuses.filter((s) => !q || s.credit.person.toLowerCase().includes(q));
        const ledger = ledgerByPerson(keep);
        return {
          totale_da_ricevere: r2(ledger.reduce((s, p) => s + p.remaining, 0)),
          persone: ledger.map((p) => ({ persona: p.person, anticipato: r2(p.lent), restituito: r2(p.returned), di_cui_a_mano: r2(p.cash), manca: r2(p.remaining), crediti_aperti: p.open, giorni_del_piu_vecchio: p.oldest, ultimo_anticipo: p.last })),
          crediti: keep.slice(0, 100).map((s) => ({
            id: s.credit.id,
            persona: s.credit.person,
            data: s.credit.date,
            importo: r2(s.credit.amount),
            restituito: r2(s.received),
            manca: r2(s.remaining),
            chiuso: s.settled,
            spesa: s.credit.party ? displayParty(s.credit.party) : null,
            divisa: s.credit.split ? { modo: s.credit.split.mode, persone: s.credit.split.with } : null,
            rimborsi_a_mano: (s.credit.payments ?? []).map((p) => ({ data: p.date, importo: r2(p.amount), come: p.how })),
            bonifici: s.repaid.map((m, i) => ({ data: m.date, importo: r2(s.repaidParts[i] ?? 0) })),
            nota: s.credit.note,
          })),
        };
      },
    },
    {
      name: "spese_ricorrenti",
      title: "Abbonamenti e spese fisse",
      description:
        "Abbonamenti, bollette e altre spese che tornano ogni mese, riconosciute dai movimenti: importo (`ogni_mesi`: 1 = ogni mese, 2 = ogni due mesi…; `stimato` se cambia ogni volta) e costo all'anno, prossimo addebito, da quando, cambi di prezzo e quelli comparsi da poco. `stato` è \"da disdire\" o \"da rivedere\" se l'utente l'ha segnato (con promemoria su Telegram `promemoria_giorni_prima` del rinnovo), altrimenti null. Le rate dei prestiti sono a parte (vedi anche `debiti_e_carte`), come i soldi messi da parte ogni mese (`messi_da_parte`, non sono spese) e le spese annuali scritte in Scadenze.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      run: async () => {
        const [o, marks, manual] = await Promise.all([ctx.overview(), listSubMarks(), listDeadlines()]);
        const yearly = manual.filter((d) => d.repeat === "yearly" && d.amount);
        const cat = await ctx.catOpts();
        const s = subscriptions(o.moves, ctx.today, cat);
        const rate = recurringSpending(o.moves, ctx.today, cat).filter((r) => r.category === "rate");
        return {
          totale_mensile: r2(s.monthly),
          totale_annuo: r2(s.yearly),
          per_categoria: s.byCategory.map((c) => ({ categoria: catLabel(c.key), al_mese: r2(c.monthly), quante: c.count })),
          spese: s.items.map((x) => ({
            controparte: displayParty(x.party),
            importo: r2(x.amount),
            ogni_mesi: x.every ?? 1,
            stimato: !!x.estimated,
            all_anno: r2(x.yearly),
            categoria: catLabel(x.category),
            volte: x.months,
            prima: x.first,
            ultima: x.last,
            prossima_prevista: x.next,
            prezzo_precedente: r2n(x.previous),
            prezzo_cambiato_il: x.changedAt,
            nuova: x.isNew,
            stato: marks[subMarkKey(x)] ? SUB_STATUS_LABELS[marks[subMarkKey(x)].status] : null,
            promemoria_giorni_prima: marks[subMarkKey(x)]?.remindDays ?? null,
          })),
          aumenti_ultimi_90_giorni: s.raised.map((x) => ({ controparte: displayParty(x.party), prima: r2(x.previous ?? 0), adesso: r2(x.amount), dal: x.changedAt })),
          rate_mensili: rate.map((x) => ({ controparte: displayParty(x.party), importo: r2(x.amount), prossima_prevista: x.next })),
          messi_da_parte: recurringSaving(o.rawMoves ?? o.moves, ctx.today).map((x) => ({ controparte: displayParty(x.party), importo: r2(x.amount), prossima_prevista: x.next })),
          annuali_da_scadenze: yearly.map((d) => ({ cosa: d.name, importo: r2(d.amount!), data: d.date, al_mese: r2(d.amount! / (12 * (d.years ?? 1))) })),
          tolte_dall_elenco: Object.values(marks).filter((m) => m.status === "chiuso" || m.status === "escluso").map((m) => ({ controparte: displayParty(m.party ?? ""), stato: SUB_STATUS_LABELS[m.status], dal: m.at.slice(0, 10) })),
        };
      },
    },
    {
      name: "scadenze",
      title: "Scadenze",
      description:
        "Calendario dei prossimi giorni: scadenze inserite dall'utente (bollo, assicurazione, revisione, tasse; con ripetizione e promemoria su Telegram; con importo e categoria sono spese programmate, che entrano nella previsione di fine mese e nel budget) e quelle che Saldi conosce già (addebiti delle carte, debiti in scadenza, rate, affitto e altre spese ricorrenti, buoni postali che scadono, soldi messi da parte come il piano di accumulo: questi hanno `tipo` risparmio e non contano nei totali).",
      inputSchema: {
        type: "object",
        properties: { giorni: { type: "integer", description: "Quanti giorni avanti (default 90)", minimum: 1, maximum: 365 } },
        additionalProperties: false,
      },
      run: async (args) => {
        const giorni = (args.giorni as number) ?? 90;
        const [o, manual] = await Promise.all([ctx.overview(), listDeadlines()]);
        const items = calendarFor(o, manual, ctx.today, giorni);
        const fund = fundOf(o, manual, ctx.today);
        const within = (n: number) => items.filter((i) => !isSaving(i) && daysUntil(ctx.today, i.date) <= n).reduce((s, i) => s + (i.amount ?? 0), 0);
        return {
          oggi: ctx.today,
          fino_al: shift(ctx.today, giorni),
          totale_prossimi_30_giorni: r2(within(30)),
          totale_periodo: r2(within(giorni)),
          messi_da_parte_nel_periodo: r2(items.filter(isSaving).reduce((s, i) => s + (i.amount ?? 0), 0)),
          scadenze: items.map((i) => ({
            data: i.date,
            tra_giorni: daysUntil(ctx.today, i.date),
            cosa: i.name,
            importo: r2n(i.amount),
            origine: i.source,
            tipo: isSaving(i) ? "risparmio" : i.source === "rata" || i.source === "debito" ? "rata" : "spesa",
            stimato: !!i.estimated,
            si_ripete: repeatLabel(i.repeat, i.years, i.every),
          })),
          fondo_spese_annuali: { al_mese: fund.monthly, all_anno: fund.yearly, dovrebbe_esserci_oggi: fund.ready, voci: fund.items.map((i) => ({ cosa: i.name, importo: r2(i.amount), prossima: i.next, al_mese: i.monthly, gia_pronti: i.ready })) },
          inserite_dall_utente: manual.map((d) => ({ id: d.id, cosa: d.name, data: d.date, importo: r2n(d.amount), si_ripete: repeatLabel(d.repeat, d.years), promemoria_giorni_prima: d.remindDays, nota: d.note, spesa_programmata: !!(d.category && d.amount), categoria: d.category ? catLabel(d.category) : null })),
          nota: "Le scadenze singole già passate restano finché l'utente non le segna come fatte (tra_giorni negativo).",
        };
      },
    },
    {
      name: "piano_12_mesi",
      title: "Piano dei prossimi 12 mesi",
      description:
        "Mese per mese, dal mese in corso: entrate (stipendio e mensilità in più), uscite (spese fisse, rate finché il debito dura, scadenze, spese di tutti i giorni come quelle recenti), soldi messi da parte, liquidità a fine mese e minimo del mese. `mesi_stretti` sono quelli sotto zero o sotto la soglia del Saldo previsto. È una stima, sempre meno precisa andando avanti.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      run: async () => {
        const o = await ctx.overview();
        const s = await getForecastSettings();
        const p = await loadYearPlan(o, ctx.today, s.account ? null : s.threshold);
        if (!p) return { mesi: [], nota: "Nessun movimento letto: riprova dopo aver aperto Saldi." };
        return {
          liquidita_oggi: r2(o.totals.cash),
          mesi: p.months.map((m) => ({ mese: m.month, entrate: m.income, uscite: m.out, messi_da_parte: m.saved, liquidita_a_fine_mese: r2(m.end), minimo: r2(m.low), note: m.notes })),
          mesi_stretti: p.tight,
          minimo: { data: p.low.date, importo: r2(p.low.balance) },
        };
      },
    },
    {
      name: "obiettivi",
      title: "Obiettivi di risparmio",
      description:
        "Traguardi di risparmio dell'utente (fondo emergenza, anticipo casa, viaggio…) con scadenza: quanto c'è già (da un conto, dalla liquidità, dal patrimonio netto o scritto a mano), quanto manca, quanto serve al mese per arrivarci in tempo e in che mese ci si arriva al ritmo indicato o al risparmio medio.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      run: async () => {
        const [o, goals] = await Promise.all([ctx.overview(), listGoals()]);
        const p = await ctx.period();
        const avg = averageMonth(monthlyFlows(o.moves, p), periodOf(ctx.today, p), true);
        const accounts = goalAccounts(o);
        const source = (l: (typeof goals)[number]["link"]) =>
          l.kind === "manual" ? "scritto a mano" : l.kind === "cash" ? "tutta la liquidità" : l.kind === "net" ? "patrimonio netto" : `conto: ${accounts.find((a) => a.id === l.id)?.name ?? "non più collegato"}`;
        return {
          risparmio_medio_mensile: avg ? r2(avg.saved) : null,
          obiettivi: goals.map((g) => {
            const current = goalCurrent(g, o);
            const base = { id: g.id, nome: g.name, traguardo: r2(g.target), entro: g.deadline, fonte: source(g.link), nota: g.note };
            if (current === null) return { ...base, errore: "Il conto collegato non è stato letto o non c'è più." };
            const pr = goalProgress(g, current, avg?.saved ?? null, ctx.today);
            return {
              ...base,
              attuale: r2(current),
              percentuale: Math.round(pr.share * 100),
              mancano: r2(pr.remaining),
              raggiunto: pr.reached,
              mesi_alla_scadenza: pr.monthsLeft,
              servono_al_mese: r2n(pr.needed),
              ritmo_al_mese: r2n(pr.pace),
              ritmo_da: pr.paceSource === "goal" ? "indicato dall'utente" : pr.paceSource === "average" ? "risparmio medio (vale per tutti gli obiettivi insieme)" : null,
              ci_arrivi_a: pr.eta,
              in_tempo: pr.onTrack,
            };
          }),
        };
      },
    },
    {
      name: "report_mese",
      title: "Report di un mese",
      description: "Report di un mese intero: entrate, spese (alla quota dell'utente per le spese divise, con a parte quelle una tantum: regali, viaggi…), risparmio (= messo da parte) e tasso di risparmio (risparmio / entrate), variazione del conto (entrate − spese − risparmio), spese per categoria con il mese prima, le spese più grandi e se l'obiettivo è stato raggiunto.",
      inputSchema: {
        type: "object",
        properties: { mese: { type: "string", description: "Mese YYYY-MM (default: l'ultimo mese intero disponibile). Se il mese dei conti parte da un altro giorno (es. il 27), 2026-12 è dal 27 novembre al 26 dicembre", pattern: MONTH } },
        additionalProperties: false,
      },
      run: async (args) => {
        const o = await ctx.overview();
        const p = await ctx.period();
        const months = reportMonths(o.moves, ctx.today, p);
        const mese = (args.mese as string) ?? months[0];
        if (!mese) throw new Error("Non ci sono ancora mesi interi nei movimenti salvati.");
        if (!months.includes(mese)) throw new Error(`Report non disponibile per ${mese}. Mesi disponibili: ${months.join(", ") || "nessuno"}.`);
        const r = monthReport(o.moves, mese, ctx.today, await ctx.catOpts(), o.budget.goal, p);
        const tot = (x: typeof r.totals) => ({ entrate: r2(x.income), spese: r2(x.spending), di_cui_una_tantum: r2(x.oneOff ?? 0), messo_da_parte: r2(x.invested), risparmio: r2(x.saved), variazione_conto: r2(x.balance), tasso_di_risparmio: x.rate === null ? null : Math.round(x.rate * 100) });
        return {
          mese: r.month,
          dal: periodStart(r.month, p),
          al: periodEnd(r.month, p),
          mesi_disponibili: months,
          totali: tot(r.totals),
          mese_prima: r.prev ? tot(r.prev) : null,
          categorie: r.categories.map((c) => ({ categoria: c.label, totale: r2(c.total), una_tantum: r2(c.oneOff ?? 0), mese_prima: r2n(c.prev), movimenti: c.count })),
          spese_piu_grandi: r.biggest.map((b) => ({ data: b.date, controparte: displayParty(b.party), importo: r2(b.amount), categoria: catLabel(b.category) })),
          obiettivo: r.goal ? { importo: r2(r.goal.amount), raggiunto: r.goal.reached } : null,
        };
      },
    },
    {
      name: "flussi_mensili",
      title: "Entrate e uscite per mese",
      description: "Per ogni mese dei movimenti salvati: entrate, spese, risparmio (= messo da parte: broker, buoni, salvadanai, bonifici di accantonamento, nel mese in cui arrivano), tasso di risparmio (risparmio / entrate) e variazione_conto (entrate − spese − risparmio), più la media dei mesi interi.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      run: async () => {
        const o = await ctx.overview();
        const p = await ctx.period();
        const flows = monthlyFlows(o.moves, p);
        const avg = averageMonth(flows, periodOf(ctx.today, p));
        return {
          mesi: flows.map((f) => ({ mese: f.month, dal: periodStart(f.month, p), al: periodEnd(f.month, p), entrate: r2(f.income), spese: r2(f.spending), messo_da_parte: r2(f.invested), risparmio: r2(f.saved), variazione_conto: r2(f.balance), tasso_di_risparmio: f.rate === null ? null : Math.round(f.rate * 100) })),
          media_mesi_interi: avg ? { entrate: r2(avg.income), spese: r2(avg.spending), risparmio: r2(avg.saved), variazione_conto: r2(avg.balance), mesi: avg.months } : null,
          nota: "Il mese in corso è parziale.",
        };
      },
    },
    {
      name: "portafoglio",
      title: "Investimenti",
      description: "Posizioni in ETF, oro e crypto (quote, valore, costo e guadagno se c'è il prezzo di carico, broker), ripartizione per tipo e buoni fruttiferi postali con valore netto di oggi (`valore_da`: manuale, scadenza = stimato dal valore a scadenza, stima = dal tasso, nominale), scadenza e netto a scadenza; `sembra_valore_a_scadenza` se il valore inserito come di oggi è quasi quello a scadenza.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      run: async () => {
        const o = await ctx.overview();
        const t = o.totals;
        return {
          totale_etf_crypto: r2(t.holdings),
          errore_prezzi: o.portfolioError,
          posizioni: byInstrument(o.holdings).map((i) => ({
            nome: i.name,
            isin_o_simbolo: i.id,
            broker: [...new Set(i.brokers)],
            quote: i.qty,
            valore: r2(i.value),
            quota_del_portafoglio: t.holdings > 0 ? Math.round((i.value / t.holdings) * 1000) / 10 : null,
            costo: r2n(i.cost),
            guadagno: r2n(i.gain),
            guadagno_percentuale: i.gain !== null && i.cost ? Math.round((i.gain / i.cost) * 1000) / 10 : null,
          })),
          per_tipo: byAssetClass(o.holdings).map((c) => ({ tipo: c.label, valore: r2(c.value) })),
          buoni_postali: o.bonds.map((b) => ({
            nome: b.name,
            sottoscritto: r2(b.capital),
            dal: b.subscribedAt,
            valore_netto: r2(b.value),
            valore_da: b.valueSource,
            anni: b.yearsHeld,
            durata_massima_anni: b.maturityYears,
            scaduto: b.matured,
            tasso_lordo: b.grossRate,
            scadenza: b.maturityDate,
            netto_a_scadenza: b.maturityNet === null ? null : r2(b.maturityNet),
            sembra_valore_a_scadenza: b.looksLikeMaturity,
          })),
          totale_buoni: r2(t.bonds),
        };
      },
    },
    {
      name: "debiti_e_carte",
      title: "Debiti e carte",
      description:
        "Debiti e prestiti e carte di credito. Per ogni debito: `residuo` è l'importo registrato (per i prestiti di solito la somma delle rate che restano, spese d'incasso comprese), `capitale_residuo` il capitale vero da restituire estinguendo oggi (solo se ci sono i numeri del contratto), rata, TAEG effettivo (calcolato dal contratto con le spese d'incasso, altrimenti quello inserito), TAN, costo reale senza la polizza finanziata, mesi e interessi che restano. `totale_debiti` è quello che pesa sul patrimonio netto: il capitale residuo dei prestiti con contratto, l'importo registrato degli altri. Carte: speso da addebitare, plafond, data di addebito.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      run: async () => {
        const o = await ctx.overview();
        return {
          totale_debiti: r2(o.totals.debts),
          debiti: o.debts.map((d) => {
            const f = debtFigures(d, ctx.today, payoff);
            return {
              id: d.id,
              nome: d.name,
              residuo: r2(d.amount),
              capitale_residuo: r2n(f.capitalLeft),
              rata_mensile: r2n(d.installment),
              taeg: f.taeg === null ? null : Math.round(f.taeg * 100) / 100,
              tan: f.tan,
              taeg_sulla_rata_base: f.taegBase,
              taeg_dichiarato: f.declaredTaeg,
              taeg_non_torna: f.taegMismatch,
              costo_reale_senza_polizza: f.realCost,
              scadenza: d.dueDate,
              rata_scalata_in_automatico: !!d.autoPay,
              rate_pagate: f.paid,
              mesi_rimasti_stimati: f.monthsLeft,
              interessi_rimasti_stimati: r2n(f.interestLeft),
              somma_rate_rimanenti: r2n(f.installmentsLeft),
              ultima_rata: f.lastDue,
              calcolato_da: f.source === "contratto" ? "piano d'ammortamento del contratto" : f.source === "stima" ? "stima da residuo, rata e TAEG" : null,
              contratto: d.loan
                ? {
                    capitale_iniziale: r2(d.loan.capital),
                    durata_mesi: d.loan.months,
                    rata_base: r2(d.loan.installment),
                    spese_incasso_mensili: r2(d.loan.collectionFee),
                    data_prima_rata: d.loan.firstDue,
                    giorno_addebito: d.loan.dueDay ?? null,
                    polizza_premio: r2n(d.loan.insurancePremium),
                    polizza_commissione: r2n(d.loan.insuranceFee),
                    estinzioni_parziali: (d.loan.prepayments ?? []).map((p) => ({ data: p.date, importo: r2(p.amount), modalita: p.mode })),
                  }
                : null,
              nota: d.note,
            };
          }),
          totale_carte: r2(o.totals.cards),
          carte: o.cards.map((c) => ({ nome: c.name, ultime_cifre: c.last4, da_addebitare: r2(c.balance), plafond: r2n(c.limit), disponibile: r2n(c.available), prossimo_addebito: c.nextCharge })),
        };
      },
    },
    {
      name: "simula_estinzione",
      title: "Simula un'estinzione anticipata",
      description:
        "Cosa succede restituendo prima una parte (o tutto) di un prestito con i numeri del contratto: per `rata` (riduci la rata) e `durata` (riduci la durata) la nuova rata o la nuova data di fine, le rate in meno, gli interessi e le spese risparmiati, la penale massima (art. 125-sexies TUB), il rimborso della polizza non goduta, il guadagno netto e il rendimento annuo dei soldi messi nell'estinzione, confrontato con conto, buoni postali ed ETF.",
      inputSchema: {
        type: "object",
        properties: {
          debito: { type: "string", description: "Nome (o parte del nome) o id del debito, come in `debiti_e_carte`" },
          importo: { type: "number", description: "Euro da restituire (oltre il capitale residuo vale come estinzione totale)", minimum: 1 },
          data: { type: "string", description: "Giorno dell'estinzione YYYY-MM-DD (default: oggi)", pattern: DATE },
          modalita: { type: "string", description: "rata = riduci la rata, durata = riduci la durata (default: entrambe)", enum: ["rata", "durata"] },
        },
        required: ["debito", "importo"],
        additionalProperties: false,
      },
      run: async (args) => {
        const o = await ctx.overview();
        const q = String(args.debito).toLowerCase().trim();
        const withLoan = o.debts.filter((d) => d.loan);
        const d = withLoan.find((x) => x.id === args.debito) ?? withLoan.find((x) => x.name.toLowerCase().includes(q));
        if (!d) {
          const names = withLoan.map((x) => x.name);
          throw new Error(names.length ? `Debito non trovato. Prestiti con il contratto: ${names.join(", ")}.` : "Nessun debito ha i numeri del contratto: inseriscili in Debiti su Saldi.");
        }
        const date = (args.data as string) ?? ctx.today;
        const amount = args.importo as number;
        const modes = args.modalita ? [args.modalita as "rata" | "durata"] : (["rata", "durata"] as const);
        const costs = loanCosts(d.loan!)!;
        const st = loanStatus(d.loan!, date);
        const show = (s: Simulation | null) =>
          s && {
            importo_rimborsato: r2(s.amount),
            estinzione_totale: s.full,
            penale: r2(s.penalty),
            rimborso_polizza: r2(s.insuranceRefund),
            esborso: r2(s.cashOut),
            nuova_rata: r2n(s.newInstallment),
            nuova_data_fine: s.newEnd,
            rate_in_meno: s.installmentsSaved,
            interessi_risparmiati: r2(s.interestSaved),
            spese_incasso_risparmiate: r2(s.feesSaved),
            guadagno_netto: r2(s.netSaving),
            rendimento_annuo: s.annualReturn === null ? null : Math.round(s.annualReturn * 100) / 100,
          };
        const sims = Object.fromEntries(modes.map((m) => [m, show(simulatePrepayment(d.loan!, amount, date, m))]));
        if (Object.values(sims).every((x) => !x)) throw new Error("Niente da simulare: il prestito è già finito in quella data.");
        const alts = compareAlternatives(costs.taeg, await getAlternatives());
        return {
          debito: d.name,
          data: date,
          prima: { capitale_residuo: r2(st.capitalLeft), rate_restanti: st.left, interessi_restanti: r2(st.interestLeft), ultima_rata: st.lastDue, rata_base: r2(d.loan!.installment) },
          ...sims,
          estinguere_o_investire: {
            tasso_del_debito: Math.round(costs.taeg * 100) / 100,
            alternative_nette: alts.map((a) => ({ alternativa: a.label, rendimento_netto: a.net, con_rischio: a.risky, rende_di_piu: a.better })),
            in_breve: compareSentence(costs.taeg, alts),
          },
          nota: "Penale massima di legge: il contratto può prevederne una più bassa. Il rimborso della polizza è pro rata dei mesi non goduti meno le spese indicate; per le estinzioni parziali in proporzione al capitale rimborsato.",
        };
      },
    },
    {
      name: "costo_conti",
      title: "Quanto costano i conti correnti",
      description:
        "Costo dei conti correnti negli ultimi 12 mesi letti (o di quelli che ci sono): canoni, commissioni sui bonifici e sugli addebiti SEPA, bolli, prelievi e altre spese, riconosciuti dalle descrizioni (categoria Costi bancari), con cashback e rimborsi del canone tolti. Per banca e per voce, stima annua, e suggerimenti quando un servizio che si paga su un conto è gratis su un altro conto dell'utente.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      run: async () => {
        const o = await ctx.overview();
        const c = bankCosts(o.rawMoves ?? o.moves, ctx.today, o.banks.map((b) => b.bank));
        return {
          dati_disponibili: coverage(o.rawMoves ?? o.moves),
          dal: c.from,
          al: c.to,
          mesi_letti: c.months,
          totale_periodo: r2(c.total),
          stima_annua: r2(c.yearly),
          banche: c.banks.map((b) => ({
            banca: b.bank,
            totale_periodo: r2(b.total),
            stima_annua: r2(b.yearly),
            al_mese: r2(b.monthly),
            cashback_e_rimborsi: r2(b.refunds),
            voci: b.lines.map((l) => ({ voce: l.label, chiave: l.item, addebiti: l.count, totale_periodo: r2(l.total), stima_annua: r2(l.yearly), ultimo: l.last })),
          })),
          suggerimenti: c.suggestions.map((x) => ({ da: x.from, a: x.to, voce: x.item, risparmio_annuo: r2(x.yearly), testo: x.text })),
        };
      },
    },
    {
      name: "salute_finanziaria",
      title: "Voto della salute finanziaria",
      description:
        "Voto da 1 a 10 della salute finanziaria di oggi, con le sei componenti pesate (mesi di autonomia, tasso di risparmio, rate sul reddito, tasso medio dei debiti, patrimonio netto con e senza beni, fondo pensione): per ognuna voto 0-10, peso, valore misurato e obiettivo. In più l'andamento mese per mese (mese dei conti) e cosa porterebbe il voto al punto successivo. Spese e risparmio sono al netto delle spese divise e senza le spese una tantum.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      run: async () => {
        const o = await ctx.overview();
        const [weights, history] = await Promise.all([getWeights(), healthHistory()]);
        const h = healthScore(healthInput(o, ctx.today), weights);
        // Il mese in corso vale il voto di adesso, non quello salvato stamattina
        const current = periodOf(ctx.today, await ctx.period());
        return {
          voto: h.score,
          prossimo_punto: h.nextScore,
          componenti: h.parts.map((p) => ({
            componente: p.key,
            nome: p.label,
            voto: p.score,
            peso: p.weight,
            valore: p.value === null ? null : Math.round(p.value * 1000) / 1000,
            valore_in_parole: p.display,
            obiettivo: p.target,
          })),
          cosa_ti_porta_al_prossimo_punto: h.next.map((n) => ({ componente: n.key, azione: n.text })),
          // Quando nessun passo da solo è alla portata: piccoli passi da fare insieme
          piano: h.plan ? { basta: h.plan.enough, passi: h.plan.steps.map((n) => ({ componente: n.key, azione: n.text })) } : null,
          componenti_calcolate: `${h.known} su ${h.parts.length}`,
          dati_mancanti: h.parts.filter((p) => p.missing).map((p) => p.label),
          andamento: history.slice(-12).map((m) => ({ mese: m.month, voto: m.month === current ? h.score : m.score })),
          pesi: weights,
        };
      },
    },
    {
      name: "buoni_pasto",
      title: "Buoni pasto",
      description:
        "Il conto dei buoni pasto, tenuto a mano: quanti ne ha l'utente adesso e quanto valgono, quanti ne arrivano al mese e quando, quanti ne ha usati dall'ultimo accredito e in media al mese, per quanti mesi bastano e gli ultimi usati. Non entrano in liquidità e patrimonio. null se il conto non è stato aperto (quelli arrivati dai cedolini sono in `stipendio`).",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      run: async () => {
        const [s, uses] = await Promise.all([getMealSettings(), listMealUses()]);
        if (!s) return { buoni_pasto: null, nota: "Conto dei buoni pasto non ancora aperto (pagina Buoni pasto)." };
        const w = mealWallet(s, uses, ctx.today);
        return {
          ne_hai: w.count,
          valore: r2(w.amount),
          valore_unitario: r2(s.value),
          al_mese: s.perMonth,
          arrivano_il_giorno: s.day,
          prossimo_accredito: w.nextCredit,
          usati_dall_ultimo_accredito: w.usedThisMonth,
          usati_in_media_al_mese: w.avgUse,
          bastano_mesi: w.monthsLeft,
          saldo_scritto_il: s.since,
          mesi: w.months.map((m) => ({ mese: m.month, arrivati: m.credited, usati: m.used })),
          ultimi_usati: uses.slice(0, 10).map((u) => ({ data: u.date, quanti: u.count, nota: u.note })),
        };
      },
    },
    {
      name: "risparmi_ottenuti",
      title: "Registro dei risparmi ottenuti",
      description:
        "Le azioni fatte dall'utente per spendere meno (es. \"Netflix Premium → Standard\", da dicembre 2026, 84 € l'anno): per ognuna il risparmio all'anno e al mese e quanto ha già fatto risparmiare; in totale il risparmio annuo di tutte le azioni, quello già ottenuto e quello dell'anno in corso.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      run: async () => {
        const s = savingsSummary(await listSavings(), ctx.today);
        return {
          totale_annuo: s.yearly,
          totale_mensile: s.monthly,
          gia_risparmiato: s.realized,
          risparmiato_quest_anno: s.thisYear,
          azioni: s.items.map((a) => ({ azione: a.action, dal: a.date, all_anno: a.yearly, al_mese: a.monthly, gia_risparmiato: a.realized, nota: a.note })),
        };
      },
    },
    {
      name: "beni",
      title: "Beni",
      description: "Beni posseduti (auto, casa, elettronica…) con valore stimato, prezzo e data d'acquisto. Non entrano nel patrimonio netto.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      run: async () => {
        const o = await ctx.overview();
        return {
          totale: r2(o.totals.beni),
          beni: o.beni.map((p) => ({ nome: p.name, categoria: p.category, valore: r2(p.value), pagato: r2n(p.purchasePrice), acquistato_il: p.purchaseDate, nota: p.note })),
        };
      },
    },
    {
      name: "pensione",
      title: "Pensione",
      description:
        "Fondi pensione con valore della posizione (dall'estratto conto, aggiornato a mano, più i versamenti mensili arrivati dopo) e totale versato; pensione pubblica stimata da INPS (vecchiaia ed eventuale anticipata, lorda e netta); proiezione del fondo fino alla pensione in tre scenari di rendimento e pensione totale netta (INPS più rendita del fondo) confrontata con lo stipendio netto di oggi. Il fondo pensione non entra nel patrimonio netto.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      run: async () => {
        const [o, settings, slips] = await Promise.all([ctx.overview(), getPensionSettings(), listPayslips()]);
        const p = o.publicPension;
        const funds = o.pensionFunds;
        const birthDate = settings.birthDate ?? slips.findLast((x) => x.birthDate)?.birthDate ?? null;
        const retireMonth = retirementMonth(birthDate, settings.retireAge, p?.from ?? null);
        const pr = retireMonth ? projectPension(funds, retireMonth, ctx.today) : null;
        const netToday = usualNet(slips);
        // Come la pagina Pensione: netto INPS più rendita del fondo nello scenario intermedio, tassata a parte
        const scenario = (label: string, from: string, monthly: number) => {
          const x = projectPension(funds, from, ctx.today);
          const tax = x ? fundPayoutTax(x.months / 12) : null;
          const fund = x && tax !== null ? x.scenarios[1].payout * (1 - tax) : 0;
          const inps = publicPensionNet(p!, monthly);
          return {
            scenario: label,
            dal: from,
            inps_netta: r2(inps),
            rendita_fondo_netta: r2(fund),
            tassa_fondo: tax,
            totale_netto: r2(inps + fund),
            rispetto_al_netto_di_oggi: netToday ? Math.round(((inps + fund) / netToday) * 100) : null,
          };
        };
        return {
          proiezione_fondo: pr
            ? {
                pensione_dal: pr.retireMonth,
                mesi: pr.months,
                capitale_oggi: r2(pr.capital),
                versamento_mensile: r2(pr.monthly),
                ancora_da_versare: r2(pr.paidIn),
                scenari: pr.scenarios.map((sc) => ({ rendimento_annuo: sc.rate, valore: r2(sc.value), in_euro_di_oggi: r2(sc.real), rendita_mensile_lorda: r2(sc.payout) })),
                ipotesi: `Rendimenti netti ipotetici, non previsioni; inflazione ${INFLATION * 100}% l'anno; capitale spalmato su ${PAYOUT_YEARS} anni.`,
              }
            : null,
          pensione_totale_netta: p
            ? [scenario("vecchiaia", p.from, p.monthly), ...(p.early ? [scenario("anticipata", p.early.from, p.early.monthly)] : [])]
            : [],
          netto_di_oggi: r2n(netToday),
          nota_tasse:
            "Netto INPS stimato con IRPEF 2026, detrazione da pensione e addizionali al 2%, su 13 mensilità. Rendita del fondo nello scenario intermedio (3%), tassata al 15% meno 0,3 punti per ogni anno oltre il 15°, minimo 9%. Euro di oggi.",
          totale_fondi: r2(o.totals.pension),
          versato_noto: r2n(o.totals.pensionContributed),
          guadagno_noto: r2n(o.totals.pensionGain),
          patrimonio_con_fondo_pensione: r2(o.totals.net + o.totals.pension),
          fondi: o.pensionFunds.map((f) => ({
            nome: f.name,
            valore: r2(f.current),
            versato: r2n(f.paid),
            versamento_mensile: r2n(f.monthly),
            // Versamenti mensili sommati da soli dopo l'ultimo valore inserito: valore e versato sono una stima finché non lo si aggiorna
            versamenti_stimati: f.payments,
            // Già trattenuti nei cedolini usciti dopo quella data (tredicesima compresa), compresi in valore e versato
            in_arrivo: r2(f.pending),
            valore_da_estratto_conto: r2(f.value),
            valore_al: f.asOf ?? f.updatedAt.slice(0, 10),
            nota: f.note,
          })),
          pensione_pubblica: p ? { assegno_mensile: r2(p.monthly), lordo: p.gross !== false, netto_stimato: r2(publicPensionNet(p)), anticipata: p.early ? { assegno_mensile: r2(p.early.monthly), netto_stimato: r2(publicPensionNet(p, p.early.monthly)), dal: p.early.from } : null, dal: p.from, mesi_mancanti: monthsUntil(p.from, ctx.today), stimata_il: p.updatedAt.slice(0, 10), nota: p.note } : null,
        };
      },
    },
    {
      name: "stipendio",
      title: "Stipendio",
      description:
        "Cedolini caricati dall'utente (PDF letti, solo i numeri): per mese (`tipo` dice se è la tredicesima o la quattordicesima, un cedolino a parte nello stesso mese di quello normale) azienda e sede, data di assunzione, banca dell'accredito, netto, lordo, IRPEF, INPS, addizionali, buoni pasto (importo, numero e valore del singolo buono se indicati), fondo pensione (tua quota, azienda, TFR), TFR maturato, ferie e permessi residui in ore. `lordo_da_verificare` true: il lordo letto è circa il doppio di quello vero (anticipo contato due volte), il netto è giusto.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      run: async () => {
        const slips = await listPayslips();
        return {
          cedolini: slips.map((p) => ({
            mese: p.month,
            tipo: p.extra ?? "mensile",
            azienda: p.employer,
            sede: p.employerCity ?? null,
            assunto_il: p.hiredAt ?? null,
            accredito: p.payDate,
            accredito_su: p.bank || p.iban ? { banca: p.bank ?? null, iban: maskIban(p.iban ?? undefined) } : null,
            netto: r2(p.net),
            lordo: r2(p.gross),
            trattenute: r2(p.deductions),
            irpef: r2n(p.irpef),
            inps: r2(p.inps),
            addizionali: r2(p.surcharges),
            fondo_pensione: { tua_quota: r2(p.pensionEmployee), azienda: r2n(employerPension(p)), tfr: p.tfrToFund ? r2n(p.tfrMonth) : 0, totale: r2(pensionInflow(p)) },
            buoni_pasto: p.mealVouchers ? { totale: r2(p.mealVouchers), numero: p.mealVoucherCount ?? null, valore_unitario: r2n(p.mealVoucherValue ?? null) } : null,
            tfr_mese: r2n(p.tfrMonth),
            tfr_maturato_totale: p.tfrPriorYears === null && p.tfrYear === null ? null : r2((p.tfrPriorYears ?? 0) + (p.tfrYear ?? 0)),
            lordo_da_verificare: grossLooksDoubled(p),
            imponibile_fiscale_anno: r2n(p.taxableYear),
            ferie_ore: p.leaveHours,
            rol_ore: p.rolHours,
          })),
        };
      },
    },
    {
      name: "storico_patrimonio",
      title: "Andamento del patrimonio",
      description: "Una fotografia al giorno del patrimonio: netto, liquidità, investito, carte e debiti. Utile per vedere come è cambiato nel tempo.",
      inputSchema: {
        type: "object",
        properties: { giorni: { type: "integer", description: "Quanti giorni indietro (default 90)", minimum: 1, maximum: 365 } },
        additionalProperties: false,
      },
      run: async (args) => {
        const o = await ctx.overview();
        const from = shift(ctx.today, -((args.giorni as number) ?? 90));
        const days = o.days.filter((s) => s.date >= from);
        return {
          primo_giorno_salvato: o.days[0]?.date ?? null,
          giorni: days.map((s) => ({ data: s.date, netto: r2(s.total), liquidita: r2(s.cash), investito: r2(s.invested), carte: r2(s.cards), debiti: r2n(s.debts) })),
        };
      },
    },
    {
      name: "cose_strane",
      title: "Avvisi e spese strane",
      description: "Cose da sistemare (consensi in scadenza, budget superati, carte vicine al plafond…) e spese strane degli ultimi giorni: addebiti doppi, importi insoliti, nuove spese ricorrenti, aumenti e micro-spese (tipo `micro`: tanti piccoli acquisti in pochi giorni nella stessa categoria o allo stesso negozio, di default 4 sotto 15 € in 7 giorni, con conteggio e totale). Le spese una tantum (etichette segnate come tali: regali, viaggi…) non fanno scattare gli avvisi di budget né quelli di spesa insolita.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      run: async () => {
        const o = await ctx.overview();
        return {
          avvisi: computeAlerts(o, ctx.today).map((a) => ({ livello: a.level, testo: a.text })),
          spese_strane: findOddities(o.moves, ctx.today, await ctx.catOpts(), microCfg(o.budget.micro)).map((x) => ({
            tipo: x.kind,
            testo: x.text,
            data: x.date,
            ...(x.kind === "micro" ? { conteggio: x.count, totale: r2(x.total ?? 0), categoria: x.category ? catLabel(x.category) : null } : {}),
          })),
          soglie_micro_spese: (() => {
            const m = microCfg(o.budget.micro);
            return { acquisti: m.count, sotto_euro: m.max, giorni: m.days };
          })(),
        };
      },
    },
    {
      name: "inflazione",
      title: "Inflazione e patrimonio",
      description: "Inflazione italiana (IPCA, Eurostat) degli ultimi 12 mesi e il suo effetto in un anno su liquidità, investimenti, debiti e patrimonio netto.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      run: async () => {
        const [o, inf] = await Promise.all([ctx.overview(), loadInflation()]);
        if (!inf) throw new Error("Eurostat non risponde, riprova più tardi.");
        const i = wealthImpact(inf, o.totals, o.days);
        return {
          ultimo_mese: inf.series.at(-1),
          media_12_mesi: inf.avg12,
          ultimi_12_mesi: inf.series.slice(-12),
          effetto_in_un_anno: i
            ? {
                tasso: i.rate,
                liquidita: { importo: r2(i.cash.amount), potere_acquisto_perso: r2(i.cash.loss) },
                investimenti: { importo: r2(i.invested.amount), rendimento_per_restare_pari: r2(i.invested.loss) },
                debiti: { importo: r2(i.debts.amount), peso_reale_in_meno: r2(i.debts.gain) },
                patrimonio_netto: { importo: r2(i.net.amount), effetto: r2(-i.net.loss) },
                dal_primo_giorno: i.real ? { dal: i.real.from, variazione_nominale: r2(i.real.nominal), variazione_reale: r2(i.real.real), inflazione_fino_a: i.real.toMonth } : null,
              }
            : null,
          fonte: "Eurostat prc_hicp_minr, indice IPCA calcolato da ISTAT",
        };
      },
    },
    {
      name: "spese_730",
      title: "Spese detraibili per il 730",
      description: "Spese sanitarie e veterinarie detraibili trovate nei movimenti per un anno, con il rimborso stimato (19% oltre la franchigia).",
      inputSchema: {
        type: "object",
        properties: { anno: { type: "string", description: "Anno YYYY (default: anno in corso)", pattern: "^\\d{4}$" } },
        additionalProperties: false,
      },
      run: async (args) => {
        const anno = (args.anno as string) ?? ctx.today.slice(0, 4);
        const [items, years] = await Promise.all([listDeductions(anno), deductionYears()]);
        const s = summarizeDeductions(items);
        return {
          anno,
          anni_disponibili: years,
          sanitarie: r2(s.health),
          veterinarie: r2(s.vet),
          rimborso_stimato: r2(s.back),
          spese: items.map((d) => ({ data: d.date, importo: r2(d.amount), controparte: displayParty(d.party), tipo: d.type, esclusa: d.excluded, origine: d.source })),
        };
      },
    },
    {
      name: "costo_auto",
      title: "Quanto costa l'auto",
      description: "Costo dell'auto al mese e all'anno per voce (rata, carburante, pedaggi, parcheggi, manutenzione, assicurazione, bollo), costo al km se noto, e quanto costerà quando la rata è finita.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      run: async () => {
        const o = await ctx.overview();
        const saved = await getCarSettings();
        const settings = saved ?? { ...EMPTY_CAR, loanId: guessCarLoan(o.debts)?.id ?? null };
        const loan = o.debts.find((d) => d.id === settings.loanId && d.installment) ?? null;
        const c = carCost(o.moves, ctx.today, settings, loan ? { installment: loan.installment!, amount: loan.amount } : null, o.catRules);
        return {
          al_mese: r2(c.monthly),
          all_anno: r2(c.yearly),
          al_km: r2n(c.perKm),
          speso_questo_mese: r2(c.thisMonth),
          al_mese_senza_rata: r2(c.withoutLoan),
          mesi_usati_per_le_medie: c.basis,
          voci: c.lines.map((l) => ({ voce: l.label, al_mese: r2(l.monthly), da: l.source })),
        };
      },
    },
  ];
}

/** Le istruzioni che Claude riceve collegandosi: cosa c'è e come leggere i numeri. */
export const INSTRUCTIONS = [
  "Saldi è l'app personale di finanza dell'utente: conti bancari letti via PSD2, conti manuali, ETF e crypto, buoni postali, carte, debiti, beni, pensione, cedolini dello stipendio, scadenze e obiettivi di risparmio.",
  "Gli importi sono in euro, le date in YYYY-MM-DD, l'ora di riferimento è Europe/Rome.",
  "Parti da `riepilogo`; per le spese usa `spese_per_categoria`, `movimenti` e `report_mese`; per abbonamenti e spese fisse `spese_ricorrenti`; per bollo, assicurazioni e addebiti in arrivo `scadenze`; per i prossimi 12 mesi `piano_12_mesi`; per i traguardi di risparmio `obiettivi`; per stipendio e pensione `stipendio` e `pensione`.",
  "I saldi sono l'ultima lettura salvata (campo `letto`), non una lettura in tempo reale; i movimenti arrivano fino a 13 mesi indietro, ma la banca ne dà solo 90-120 giorni: quelli più vecchi ci sono solo se Saldi li aveva già letti (vedi il campo `dati_disponibili`).",
  `Categorie di spesa: ${CAT_KEYS.map((k) => `${k} = ${catLabel(k)}`).join(", ")}; l'utente può averne di personalizzate (chiave x_…), con regole per nome (es. Bim* → Spesa).`,
  "Le spese divise con altri contano per la quota dell'utente (campi `netto` e `lordo`; chi deve cosa in `crediti_persone`); le spese una tantum (regali, viaggi, elettronica) contano nei totali ma non in medie, spesa abituale e avvisi.",
  "Rispondi in italiano. Non sei un consulente finanziario autorizzato: dai numeri e ragionamenti, non raccomandazioni di investimento personalizzate.",
].join(" ");
