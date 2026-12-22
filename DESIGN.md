# Linee guida: grafica e animazioni del sito

Questo file contiene istruzioni per Claude Code. Seguile ogni volta che lavori su UI, stile o animazioni di questo progetto.

## Obiettivo

Il sito deve sembrare progettato da un designer senior, non generato da un'AI. Evita i default generici e scegli una direzione estetica precisa e coerente.

## Da evitare (default "da AI")

- Font Inter, Roboto, Arial o di sistema come scelta principale
- Gradienti viola/blu e sfondi con blob sfocati
- Card tutte uguali in griglie da 3
- Hero con titolo + sottotitolo + 3 bottoni
- Fade-in su ogni elemento della pagina
- Emoji usate come icone
- Ombre dure o troppo scure

## Design system (rispettalo sempre)

Prima di scrivere codice, definisci questi token in un unico punto (variabili CSS o config Tailwind) e usa solo quelli:

- **Colori**: un neutro di base (scala 50–950), 1 solo colore d'accento, colori semantici (successo, errore, avviso). Contrasto testo minimo WCAG AA.
- **Font**: 2 al massimo, uno display per i titoli e uno per il testo. Fonti: Google Fonts o Fontshare (es. Satoshi, General Sans, Clash Display, Geist).
- **Scala tipografica**: gerarchia netta (es. 12 / 14 / 16 / 20 / 24 / 32 / 48 / 64 px), interlinea 1.5 per il testo e 1.1–1.2 per i titoli, letter-spacing leggermente negativo sui titoli grandi.
- **Spaziature**: solo multipli di 4 (4 / 8 / 12 / 16 / 24 / 32 / 48 / 64 / 96 / 128).
- **Raggi**: 1–2 valori coerenti in tutto il sito.
- **Ombre**: morbide e stratificate (più livelli a bassa opacità); bordi da 1px a bassa opacità al posto di ombre pesanti.

## Layout e componenti

- Hero con una sola idea forte e una sola call to action principale.
- Varia il ritmo delle sezioni (larghezze, allineamenti, densità) invece di ripetere lo stesso blocco.
- Usa molto spazio bianco: in caso di dubbio, aumenta le spaziature.
- Come base puoi usare componenti di qualità (shadcn/ui, Magic UI, Aceternity UI), ma adattali al design system: non copiarli così come sono.
- Tutti gli elementi interattivi hanno stati hover, active, focus-visible e disabled.

## Animazioni

Intenzionali e coerenti. Ogni animazione deve avere uno scopo: dare feedback, guidare l'attenzione, raccontare il contenuto o spiegare una transizione. Il sito deve avere almeno 2–3 momenti "wow" con animazioni complesse (vedi "Animazioni avanzate"), mentre il resto dell'interfaccia resta pulito e sobrio.

### Librerie

- React: Motion (ex Framer Motion)
- Animazioni legate allo scroll: GSAP + ScrollTrigger
- Smooth scroll: Lenis (solo se serve davvero)
- Siti semplici: transizioni CSS e View Transitions API

### Regole

- Durate: 130–200 ms per la UI (hover, toggle, menu, pagine), 300 ms per le entrate di sezione, mai oltre 500 ms per disegnare un grafico
- Easing custom, mai `linear` per i movimenti. Default: `cubic-bezier(0.22, 1, 0.36, 1)`
- Anima solo `transform` e `opacity`, così resta fluido a 60 fps. Niente animazioni su width, height, top o left.
- Stagger di 40–80 ms sugli elementi di una lista
- Entrate sobrie: spostamento di 8–24 px + opacità, niente rimbalzi esagerati
- Ogni animazione d'entrata parte una volta sola, non a ogni scroll
- Rispetta sempre `prefers-reduced-motion`, disattivando o riducendo il movimento
- Curare sempre le microinterazioni (hover, press, focus, caricamenti, skeleton): sono la base, gli effetti avanzati si aggiungono sopra

## Animazioni avanzate

Implementa le tecniche seguenti dove hanno senso per il contenuto. Non serve usarle tutte: scegline 4–6 e realizzale bene.

### Scroll storytelling (GSAP + ScrollTrigger)

- Sezioni pinnate con `scrub`: la sezione resta ferma mentre l'animazione avanza con lo scroll
- Timeline coordinate su più elementi (testo, immagini, forme) legate allo stesso trigger
- Scroll orizzontale dentro una sezione verticale (gallerie, processi, timeline)
- Card impilate (sticky stack) che si sovrappongono scalando leggermente
- Parallax a più livelli con velocità diverse (sottile: 10–30% di differenza)
- Barra di avanzamento della lettura o della sezione

### Testo

- Reveal dei titoli per riga, parola o carattere (GSAP SplitText o split manuale), con mask/clip-path dal basso
- Testo che cambia peso, colore o opacità parola per parola durante lo scroll
- Effetto scramble/decode su etichette o numeri
- Contatori numerici animati all'entrata in vista
- Marquee infinito con velocità che reagisce allo scroll

### Transizioni e layout

- Transizioni tra pagine (View Transitions API, oppure `AnimatePresence` di Motion)
- Shared element transition: un'immagine o una card che si espande nella pagina di dettaglio (`layoutId` di Motion)
- Animazioni di layout su filtri, riordinamenti e accordion (`layout` di Motion)
- Reveal di immagini con `clip-path` (cerchio, rettangolo che si apre, diagonale)

### Interazione e fisica

- Animazioni spring (stiffness/damping) al posto delle durate fisse per gli elementi trascinabili o reattivi
- Bottoni magnetici che seguono leggermente il cursore
- Cursore personalizzato che cambia forma sopra link, immagini e bottoni (solo desktop)
- Card con tilt 3D e riflesso luminoso che segue il mouse
- Elementi trascinabili con inerzia (drag + momentum)
- Spotlight/gradiente che segue il cursore su sfondi o bordi delle card

### SVG e grafica

- Disegno progressivo di path SVG (`stroke-dashoffset`) legato allo scroll
- Morphing tra forme SVG
- Gradient mesh o blob animati in modo lento e organico come sfondo
- Icone animate con Lottie o Rive per stati e illustrazioni

### 3D e WebGL (solo se il progetto lo giustifica)

- Scena React Three Fiber / Three.js nell'hero, con oggetto che reagisce a mouse e scroll
- Effetti shader su hover delle immagini (distorsione, onda, RGB shift)
- Sistemi di particelle leggeri
- Carica il 3D in modo lazy e prevedi un fallback statico (immagine) su mobile e dispositivi lenti

### Regole tecniche per le animazioni complesse

- In React usa `useGSAP` (o `gsap.context`) per fare il cleanup ed evitare leak e animazioni duplicate
- Registra i plugin GSAP una sola volta; chiama `ScrollTrigger.refresh()` dopo il caricamento di immagini e font
- Usa `will-change` solo durante l'animazione, non in modo permanente
- Avvia le animazioni con IntersectionObserver o ScrollTrigger, non con listener di scroll manuali
- Su mobile semplifica: niente cursore custom, meno parallax, niente pin troppo lunghi
- Con `prefers-reduced-motion` mostra lo stato finale senza movimento
- Verifica i 60 fps con il pannello Performance di Chrome; se scattano, semplifica
- Nessuna animazione deve bloccare la lettura o ritardare l'accesso ai contenuti di oltre 1 secondo

## Metodo di lavoro

Procedi per passaggi, uno alla volta, verificando dopo ciascuno:

1. Tipografia e gerarchia
2. Spaziature e griglia
3. Colore e contrasto
4. Componenti (bottoni, card, navigazione, form)
5. Responsive (mobile 375px, tablet 768px, desktop 1440px)
6. Microinterazioni e animazioni di base
7. Animazioni avanzate, una sezione alla volta, verificando fluidità e resa visiva dopo ciascuna

## Verifica visiva (obbligatoria)

Se è disponibile un MCP browser (Playwright o Chrome DevTools):

1. Avvia il dev server e apri la pagina
2. Fai screenshot desktop e mobile
3. Se esiste un riferimento (es. `reference.png`), confrontalo ed elenca le differenze visive
4. Critica il risultato come un senior designer severo: elenca almeno 10 problemi concreti
5. Correggili e ripeti finché il risultato non è all'altezza

Non dichiarare finito un lavoro visivo senza averlo guardato.

## Riferimenti di stile

Ispirati alla qualità di: Linear, Vercel, Stripe, Raycast, e ai siti su Awwwards e Godly. Prendi ritmo, spaziature, tipografia e cura dei dettagli, non i contenuti o i marchi.

## Le scelte di Saldi (da rispettare nelle modifiche)

- **Direzione**: app bancaria moderna. Grigi freddi, un solo accento blu elettrico (`--accent` #2F6BFF), carte piatte con bordi sottili (nel tema chiaro carte bianche su fondo grigio perla con un'ombra appena accennata), totali come cifre grandi sulla pagina con i centesimi più piccoli.
- **Temi**: segue il telefono. I colori del tema scuro sono in `:root`, quelli del chiaro nel blocco `@media (prefers-color-scheme: light)` subito sotto: ogni nuovo colore va scritto in tutti e due.
- **Token**: tutti in testa a `app/globals.css`: neutri `--n-50…--n-950`, ruoli (`--bg`, `--surface`, `--text`, `--muted`, `--glass`…), accento pieno `--accent` e accento come testo o icona `--accent-fg`, semantici (`--positive`, `--negative`, `--warn-text`), serie dati `--s1…--s5`, categorie `--c0…--c8`, scala `--fs-*`, spaziature `--sp-*`, raggi `--radius` / `--radius-sm` (`--round` solo per barre, puntini e badge), ombre `--shadow*` e `--card-shadow`, movimento `--ease`, `--t-fast`, `--ease-move`, `--t-ui`, `--t-move`, `--t-enter`, `--t-draw`, `--stagger`.
- **Font**: solo Geist (locale in `app/fonts/`): titoli e cifre in semibold con cifre tabellari e spaziatura stretta.
- **Movimento**: dice dove sei e quale cifra è cambiata; ciò che vedi ogni giorno non si ripete. Grafici, barre e anelli si disegnano solo alla prima visita di una pagina nella sessione (`<html data-fresh>`, `app/first-visit.tsx` + script in `app/layout.tsx`): le loro animazioni vanno scritte sotto `:root[data-fresh]`, nella sezione "Movimento" di `globals.css`. Con lei anche le entrate di sezione (`app/reveal-on-view.tsx`, 12 px, 300 ms). Avvisi e riquadri in alto sono visibili subito. Tra le pagine `app/template.tsx` (View Transitions, 200 ms, 12 px). Righe apribili: `app/fold-motion.tsx`, l'unico punto dove si anima un'altezza; una freccetta nuova va scritta con `[open]:not([data-closing])`. Tempi solo dai token: `--ease` per ciò che entra, `--ease-move` per ciò che si sposta, `--t-fast`, `--t-ui`, `--t-move`, `--t-enter`, `--t-draw`.
- **Momenti forti**: il totale che si aggiorna (`app/count-up.tsx`: girano solo le cifre cambiate, lampo verde o rosso; `good` dice da che parte è una buona notizia), il grafico che si trasforma da un periodo all'altro e si esplora col dito (`app/trend-chart.tsx`), la carta toccata che si sposta nel suo dettaglio (`app/pay-card.tsx`, con la copia nello scheletro), "Il tuo anno" con frase che si accende, schede in orizzontale su computer e mazzo che si impila su telefono (`app/bilancio/anno/year-story.tsx`, GSAP + ScrollTrigger).
- **Icone**: `public/icons/*` e `app/favicon.ico`, S bianca in Geist su blu pieno. Le icone dell'interfaccia (`app/icons.tsx`) hanno `pathLength=1` e la classe `ico ico-<nome>`: si muovono solo la voce della barra in basso che si accende, l'occhio e aggiorna (sezione "Icone vive" di `globals.css`). Le altre stanno ferme.
- **Barra in basso (telefono)**: alla maniera di iOS, una capsula di vetro sospesa (token `--lg-*`) con il riflesso sul bordo; la voce accesa sta in una lente che scivola senza rimbalzo tra le voci (view transition `nav-tab`), icona piena e testo in blu. La barra sta fuori dalla testata (`app/nav.tsx`): dentro, il nome di transizione della testata spegnerebbe la sfocatura. L'icona si disegna solo quando cambi gruppo (`app/tab-draw.tsx`). Nel CSS scrivi `-webkit-backdrop-filter` prima di `backdrop-filter`, altrimenti la compilazione tiene solo il prefissato e Chrome non sfoca.
- **Pagine e schede**: 31 pagine; quello che risponde alla stessa domanda sta in una pagina sola. Bilancio (Mese, Anno, Budget), Portafoglio e Debiti e carte usano le schede `HUBS` di `app/nav-items.ts`; Categorie ha le sue due pillole (`app/categorie/tabs.tsx`). Prima di aggiungere una pagina, cerca quella in cui il contenuto sta già. Se una pagina si sposta, il vecchio indirizzo va in `next.config.ts`.
- **Sottomenu**: pillole arrotondate (`--round`); i sottomenu di secondo livello (`.hubtabs`) sono un controllo segmentato con la voce attiva su `--seg-on`.
- **Nascondi importi**: ogni nuova classe che mostra un importo va aggiunta alle liste `[data-private]` di `globals.css`.
- **Testata**: gli strumenti (cerca, nascondi importi, profilo, aggiorna, esci) stanno in una sola capsula `.tools`, solo icone con l'etichetta per i lettori di schermo.
- **Blocchi a cifre** (cedolino, dettaglio di una carta, previsione in Bilancio): `.slip-card` con titolo e totale in testa, `.slip-stats` per i numeri affiancati, `.slip-bar` per le quote di un totale (colori `--accent`, `--s2`, `--s5`) e `.slip-rows` per il dettaglio. Niente riquadri dentro i riquadri.
