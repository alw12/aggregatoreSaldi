# Sei schermate ripensate: piano di lavoro

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Portafoglio, Buoni postali, Carte di credito, Stipendio, Salute e Scadenze con la forma da app bancaria della Panoramica.

**Architecture:** Pochi helper puri testati (`lib/screen-view.ts`) e pochi componenti server di presentazione
(`app/screen-ui.tsx`) riusati dalle sei pagine; stile in una sezione nuova in fondo a `app/globals.css`. Dati, API e
nomi dei campi dei form restano identici.

**Tech Stack:** Next.js 16.3 App Router (componenti server), React 19, CSS puro, vitest.

**Spec:** `docs/superpowers/specs/2026-12-19-sei-schermate-design.md`

## Global Constraints

- Nessuna dipendenza nuova; nessun `"use client"` nuovo (il `<details>` fa da riga espandibile).
- Form: stesse `action` e stessi `name` di oggi (`/api/portfolio`, `/api/bonds`, `/api/balances`, `/api/cards`, `/api/payslip`, `/api/health`, `/api/deadlines`).
- Colori solo dai token esistenti (`--positive`, `--negative`, `--accent`, `--brand-gradient`, `--s1..s5`, `--c1..c8`).
- Movimento solo `transform`/`opacity`, dentro `@media (prefers-reduced-motion: no-preference)`; blur con fallback sotto `prefers-reduced-transparency: reduce`.
- Segni e testo scritti accanto al colore (es. "+4,2%"), anelli e barre con `role`/`aria-label`.
- Testi in italiano, nello stile delle pagine esistenti.
- Alla fine: `npx tsc --noEmit`, `npx eslint app lib`, `npx vitest run` puliti.

## Review Focus

1. **"Nascondi importi"** (`[data-private]`): ogni nuova classe che mostra euro o percentuali va aggiunta alla lista blur in `globals.css` (Task 2; verificata in Task 9).
2. **Liste vuote**: zero posizioni, buoni, carte, cedolini, scadenze, nessun voto: il modulo "aggiungi" resta raggiungibile e aperto come oggi (Task 3–8, controllo a schermo in Task 9).
3. **Dati mancanti**: posizione senza prezzo (`value === null`, mostra `error`), senza carico (niente pillola), buono senza durata (niente barra), carta senza plafond/giorno/ultime cifre, salute senza mese precedente: nessun "NaN", "null" o barra vuota (test in Task 1, controllo in Task 9).
4. **Telefono stretto (360 px)**: nomi lunghi di ETF e cifre grandi non escono dalla carta né dalla riga (Task 9, screenshot a 360 px).
5. **"Aggiorna speso" della carta** cambia solo il saldo: nome, ultime cifre, plafond e giorno restano quelli salvati (Task 5, Step 3).

---

### Task 1: Helper puri delle schermate

**Files:**
- Create: `lib/screen-view.ts`
- Test: `test/screen-view.test.ts`
- Modify: `app/scadenze/page.tsx` (usa `dueLabel` al posto della funzione locale `left`)

**Interfaces:**
- Produces:
  - `tickerOf(h: { id: string; symbol: string | null; name: string }): string`: 1–4 caratteri maiuscoli per il tondo della posizione.
  - `stackSegments(rows: { key: string; label: string; value: number }[]): { key: string; label: string; value: number; share: number }[]`: senza valori ≤ 0, dal più grande, `share` che somma a 1.
  - `bondProgress(subscribedAt: string, maturityYears: number | null, today: string): { year: number; of: number; ratio: number } | null`
  - `dueLabel(today: string, date: string): string`: "oggi", "domani", "tra N giorni", "scaduta da N giorni"/"scaduta da 1 giorno" (stesso testo della `left` di oggi in `app/scadenze/page.tsx`, che usa `daysUntil` da `lib/deadlines.ts`).
  - `ringRatio(value: number, max: number): number`: fra 0 e 1, 0 se `max <= 0` o valore non finito.

- [ ] **Step 1: Write the failing tests** in `test/screen-view.test.ts`:

```ts
expect(tickerOf({ id: "IE00B44Z5B48", symbol: "SPYI.DE", name: "SPDR MSCI ACWI IMI" })).toBe("SPYI");
expect(tickerOf({ id: "BTC-EUR", symbol: "BTC-EUR", name: "Bitcoin" })).toBe("BTC");
expect(tickerOf({ id: "IE00BK5BQT80", symbol: null, name: "Vanguard FTSE All-World" })).toBe("VFA"); // iniziali delle parole, max 4
expect(tickerOf({ id: "IE00BK5BQT80", symbol: null, name: "" })).toBe("IE");
expect(stackSegments([{ key: "a", label: "A", value: 30 }, { key: "b", label: "B", value: 0 }, { key: "c", label: "C", value: 70 }]).map((s) => [s.key, s.share])).toEqual([["c", 0.7], ["a", 0.3]]);
expect(stackSegments([])).toEqual([]);
expect(bondProgress("2022-12-19", 12, "2026-12-19")).toEqual({ year: 5, of: 12, ratio: 4 / 12 });
expect(bondProgress("2022-12-19", null, "2026-12-19")).toBeNull();
expect(bondProgress("2010-01-01", 10, "2026-12-19")).toEqual({ year: 10, of: 10, ratio: 1 });
expect(dueLabel("2026-12-19", "2026-12-19")).toBe("oggi");
expect(dueLabel("2026-12-19", "2026-12-20")).toBe("domani");
expect(dueLabel("2026-12-19", "2026-12-28")).toBe("tra 9 giorni");
expect(dueLabel("2026-12-19", "2026-12-18")).toBe("scaduta da 1 giorno");
expect(ringRatio(7.5, 10)).toBe(0.75); expect(ringRatio(12, 10)).toBe(1); expect(ringRatio(3, 0)).toBe(0); expect(ringRatio(NaN, 10)).toBe(0);
```

- [ ] **Step 2: Run** `npx vitest run test/screen-view.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement** the five functions in `lib/screen-view.ts`. `tickerOf`: symbol prima del primo `.` o `-`; altrimenti iniziali delle parole del nome (solo lettere/cifre, max 4); altrimenti le prime 2 lettere dell'id. `bondProgress`: `year` = anni interi trascorsi + 1, al massimo `of`; `ratio` = anni interi trascorsi / `of`, al massimo 1.
- [ ] **Step 4: Run** `npx vitest run test/screen-view.test.ts`. Expected: PASS. Then replace `left` in `app/scadenze/page.tsx` with `dueLabel`; `npx tsc --noEmit` clean.
- [ ] **Step 5: Commit** `git commit -m "Helper per le schermate ripensate"`.

### Task 2: Componenti condivisi e stile

**Files:**
- Create: `app/screen-ui.tsx`
- Modify: `app/globals.css` (sezione nuova "Schermate ripensate" in fondo; lista `[data-private]`)

**Interfaces:**
- Consumes: `ringRatio`, `stackSegments` (Task 1); `.balance-card`, `.balance-shine`, `.hero-*`, `.chip` esistenti.
- Produces (componenti server):
  - `HeroCard({ label, value, stamp?, chips?, children? }: { label: string; value: ReactNode; stamp?: ReactNode; chips?: ReactNode; children?: ReactNode })`: stesso markup della carta della Panoramica (`section.hero.balance-card` con `balance-shine`).
  - `GainPill({ gain, cost }: { gain: number | null; cost: number | null })`: `span.pill.up|down` con "+4,2%"; `null` se manca il costo.
  - `StackBar({ caption, rows }: { caption: string; rows: { key: string; label: string; value: number }[] })`: una barra a segmenti (`--c1..c8` per indice) e legenda con importo e quota; `null` se nessun valore.
  - `Ring({ value, max, label, size = 120, children }: { value: number; max: number; label: string; size?: number; children?: ReactNode })`: SVG con traccia e arco (`stroke-dasharray` da `ringRatio`), `role="img"` e `aria-label={label}`, contenuto al centro.
  - `RowFold({ head, children }: { head: ReactNode; children: ReactNode })`: `details.row-fold > summary` con `head`, il corpo con le azioni.
- Classi CSS: `.pill.up/.down`, `.stack`, `.stack-seg`, `.stack-legend`, `.ring`, `.row-fold`, `.row-fold-body`, `.pay-card` (carta di credito disegnata), `.progress` (barra semplice), `.dropzone`, `.timeline`, `.due-next`. Classi con importi da aggiungere al blur: `.pill`, `.stack-legend`, `.pay-card-figs`, `.ring-value`, `.bond-figs`.

- [ ] **Step 1: Implement** `app/screen-ui.tsx` and the CSS section. `RowFold` summary: niente marcatore di default, freccia ruotata a 90° quando aperto (solo `transform`, dentro `no-preference`).
- [ ] **Step 2: Verify** `npx tsc --noEmit && npx eslint app lib`. Expected: no output.
- [ ] **Step 3: Commit** `git commit -m "Componenti condivisi delle schermate"`.

### Task 3: Portafoglio (`app/portfolio/page.tsx`)

**Interfaces:** Consumes `HeroCard`, `GainPill`, `StackBar`, `RowFold`, `tickerOf`, `TxAvatar` (`app/avatar.tsx`).

- [ ] **Step 1:** In alto `HeroCard` con label "Portafoglio", valore `all.value`, chip con guadagno (`signed` + pct come `Gain` di oggi), "investiti X" (con la nota parziale), "N posizioni · M broker". Un solo `StackBar` "Per tipo di investimento" (da `byAssetClass`) al posto dei due `HoldingBars`; se c'è una classe sola, `StackBar` per strumento.
- [ ] **Step 2:** Filtro broker: se più di un broker, link-pillola `?broker=` (`.subnav`-like, "Tutti" + broker), lista filtrata server-side; i parametri `error`/`warning` restano. Il default del form "aggiungi" segue il broker scelto (oggi `sp.broker` → `lastBroker`, stesso parametro).
- [ ] **Step 3:** Ogni posizione è un `RowFold`: head = tondo con `tickerOf` (colore `--c{n}` per classe), nome, "N quote · prezzo", a destra valore (o `h.error`) e `GainPill`. Corpo: ISIN/simbolo, tipo, carico, nota "Anche su…", bottone "Modifica" (link `?edit=<broker>:<id>#modulo` che precompila il form con quote, carico, tipo, nome, prezzo manuale) ed "Elimina" (form di oggi).
- [ ] **Step 4: Verify** `npx tsc --noEmit && npx eslint app`; screenshot telefono e desktop con i dati finti (Task 9 descrive l'ambiente). Expected: carta in alto, una barra, righe con pillole; "Modifica" apre il modulo precompilato.
- [ ] **Step 5: Commit** `git commit -m "Portafoglio come un'app di broker"`.

### Task 4: Buoni postali (`app/buoni/page.tsx`)

- [ ] **Step 1:** `HeroCard` "Buoni fruttiferi postali": valore totale (≈ se qualche valore è stimato), chip "interessi maturati" = totale − capitali, "a scadenza" = somma `maturityNet` dei non scaduti.
- [ ] **Step 2:** Ogni buono come card: nome e badge "scaduto"; `.progress` da `bondProgress` con testo "anno 5 di 12" (assente se `null`); `.bond-figs` "oggi X → a scadenza Y il <data>"; fonte del valore in piccolo; avviso "È il valore a scadenza" di oggi invariato; Modifica/Elimina in un `RowFold` "Azioni" o in riga piccola sotto.
- [ ] **Step 3:** Modulo: serie, importo, data visibili; tasso, durata, valore a scadenza, valore di oggi e il testo d'aiuto in un `<details>` "Altri dettagli" (aperto se il buono in modifica ne ha uno valorizzato).
- [ ] **Step 4: Verify** tsc, eslint, screenshot. **Step 5: Commit** `git commit -m "Buoni postali con la strada verso la scadenza"`.

### Task 5: Carte di credito (`app/carte/page.tsx`)

- [ ] **Step 1:** In alto riga totale "Da addebitare" come oggi ma in `HeroCard` (valore negativo in rosso chiaro). Ogni carta come `.pay-card` (sfumatura `--brand-gradient` scurita, nome, "•••• 1234", in basso `.pay-card-figs` speso e disponibile) e sotto: `Meter` del plafond se c'è, "addebito il <data> · <dueLabel>" se c'è `nextCharge`.
- [ ] **Step 2:** "Aggiorna speso": form inline `method="post" action="/api/cards"` con hidden `id`, `name`, `last4`, `limit`, `chargeDay` (valori salvati, numeri con la virgola come `it()`), un input `balance` e "Salva"; più link "Modifica" e form "Elimina".
- [ ] **Step 3: Verify Review Focus 5:** con il dev server, invia il form inline con `balance=12,50`, poi `GET /carte` e controlla che nome, ultime cifre, plafond e giorno siano invariati e lo speso sia 12,50 €.
- [ ] **Step 4: Verify** tsc, eslint, screenshot. **Step 5: Commit** `git commit -m "Carte di credito disegnate come carte"`.

### Task 6: Stipendio (`app/stipendio/page.tsx`)

- [ ] **Step 1:** `HeroCard` "Netto di <mese>": valore `last.net`, chip con differenza dal mensile precedente (`regular.at(-2)`, con `Delta` di `app/delta.tsx`, `good="up"`), "accreditato il …", "media N mesi". Il bottone "Apri il cedolino" resta subito sotto. Le tile Lordo/Buoni pasto diventano chip della carta.
- [ ] **Step 2:** "Dove va il lordo" diventa `StackBar` (stesse voci di oggi); "Netto mese per mese" resta l'unico grafico a linea. Buoni pasto, fondo pensione, TFR, ferie restano (stile invariato).
- [ ] **Step 3:** Cedolini: ogni cedolino un `RowFold` (head: mese, "arrivato il …", netto); corpo: lordo/IRPEF/INPS/buoni, conto di accredito, "Vedi" ed "Elimina".
- [ ] **Step 4:** Upload come `.dropzone`: `label` grande con icona `report`, testo "Trascina qui i PDF o tocca per sceglierli", `input type=file` che copre il riquadro (stessi `name="files"`, `multiple`, `accept`); nota e bottone "Carica" invariati.
- [ ] **Step 5: Verify** tsc, eslint, screenshot (serve un cedolino finto nel seed, Task 9). **Step 6: Commit** `git commit -m "Stipendio con il netto in primo piano"`.

### Task 7: Salute (`app/salute/page.tsx`)

- [ ] **Step 1:** In alto una carta con `Ring` grande (`value=health.score`, `max=10`, label "Voto 7,4 su 10"), al centro `.ring-value` col voto, accanto la variazione dal mese prima, punto debole e "prossimo punto".
- [ ] **Step 2:** Le sei componenti in griglia di riquadri (`.tiles`), ognuno con `Ring` piccolo (size 56), nome, `display` e "obiettivo …"; componenti con peso 0 attenuate con la scritta "non conta".
- [ ] **Step 3:** "Cosa ti porta a N": una scheda per passo con `IconBubble` e testo. "Andamento": barre verticali (altezza = voto/10, etichetta mese e voto sotto, `aria-label` per barra) al posto delle 12 righe.
- [ ] **Step 4:** Modulo pesi dentro `<details className="card">` "Quanto conta ogni componente" (chiuso; aperto se `ok` o `error`).
- [ ] **Step 5: Verify** tsc, eslint, screenshot. **Step 6: Commit** `git commit -m "Salute con il voto ad anello"`.

### Task 8: Scadenze (`app/scadenze/page.tsx`)

- [ ] **Step 1:** In alto `.due-next`: la prima scadenza (la lista è già in ordine di data) con `IconBubble`, nome, importo, data e `dueLabel` grande; chip "nei prossimi 30 giorni" col totale.
- [ ] **Step 2:** Sotto, `.timeline` per mese (titolo mese + totale): ogni voce con `IconBubble` per fonte (`manuale`→`calendar`/`s1`, `carta`→`card`/`neg`, `debito`→`receipt`/`warn`, `ricorrente`→`repeat`/`s2`, `buono`→`coins`/`s3`), giorno, nome, importo; per le manuali "Fatto" (form di oggi) e "Modifica".
- [ ] **Step 3:** "Le tue scadenze" e il modulo restano, con lo stile delle righe nuove.
- [ ] **Step 4: Verify** tsc, eslint, screenshot. **Step 5: Commit** `git commit -m "Scadenze come linea del tempo"`.

### Task 9: Verifica a schermo e consegna

- [ ] **Step 1:** Ambiente: `redis-server --port 6390`, shim Upstash e seed in `/tmp/claude-0/s/427003526720/scratchpad/shim/` (riavviarli se fermi); aggiungere al seed 3 cedolini finti (chiave di `lib/payslip-store.ts`) e una seconda scadenza; dev server con `shim/dev.sh`.
- [ ] **Step 2:** Screenshot delle sei pagine a 360 px, iPhone 13 e 1280 px; poi con "nascondi importi" attivo; poi con `reducedMotion: "reduce"`. Expected: nessun overflow, nessun importo leggibile in privato, nessuna animazione con riduzione.
- [ ] **Step 3:** Stati vuoti: svuotare portafoglio, buoni, carte, scadenze manuali nel Redis locale e ricaricare. Expected: messaggio vuoto e modulo aperto.
- [ ] **Step 4:** `npx tsc --noEmit && npx eslint app lib && npx vitest run`. Expected: tutto verde.
- [ ] **Step 5:** Push su `claude/wizardly-heisenberg-mn4bz0`, aggiornare la descrizione della PR #42 con una sezione "Sei schermate ripensate".
