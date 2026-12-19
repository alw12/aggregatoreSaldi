# Ripensare sei schermate di Saldi

Data: 2026-12-19. Stato: approvato dall'utente ("Vai con la proposta").

## Perché

Portafoglio, Buoni postali, Carte di credito, Stipendio, Salute e Scadenze hanno ancora la forma di prima del restyle
bancario (PR #42): righe di testo fitte, Modifica/Elimina su ogni riga, un modulo lungo in fondo. Devono sembrare
schermate di un'app bancaria, come la Panoramica: una carta in alto con la cifra che conta, liste leggibili con
avatar e pillole, azioni dentro il dettaglio della voce.

## Obiettivi

- **Portafoglio** (`/portfolio`): carta in alto con valore totale, guadagno € e %, investito. Una sola barra divisa per
  tipo di investimento al posto dei due grafici a barre. Posizioni come nell'app di un broker: sigla nel tondo colorato,
  nome e quote, a destra valore e pillola verde/rossa con la %. Filtro a pillole per broker (solo se più di uno).
  Modifica ed Elimina si aprono toccando la posizione.
- **Buoni postali** (`/buoni`): carta in alto con valore di oggi e interessi maturati. Ogni buono con una barra dalla
  sottoscrizione alla scadenza ("anno 4 di 12") e "oggi X → a scadenza Y". Modulo: serie, importo e data visibili, il
  resto in "Altri dettagli".
- **Carte di credito** (`/carte`): ogni carta disegnata come una carta (sfumatura, •••• 1234), barra del plafond,
  "addebito tra N giorni". Campo "Aggiorna speso" sulla carta, senza aprire il modulo completo.
- **Stipendio** (`/stipendio`): in alto l'ultimo netto con la differenza dal mese prima; un solo grafico mese per mese;
  cedolini in lista compatta; caricamento come riquadro dove trascinare il file.
- **Salute** (`/salute`): voto grande in un anello con la variazione; sei componenti come riquadri con il loro anello;
  "Cosa ti porta a N" come schede-azione; andamento come grafico a barre; pesi in un pannello chiuso.
- **Scadenze** (`/scadenze`): la prossima in evidenza con il conto alla rovescia; sotto una linea del tempo con
  un'icona per tipo (carta, debito, auto, spesa fissa, buono) e "Fatto" sulla riga.

## Non obiettivi

- Nessun cambiamento a dati, calcoli, API o rotte dei form (`/api/portfolio`, `/api/bonds`, `/api/cards`, ecc.): gli
  stessi campi con gli stessi nomi.
- Niente bonifici né letture più frequenti: sono domande separate.
- Le altre pagine restano come sono.

## Anti-obiettivi

- Perdere funzioni: ogni azione di oggi (elimina, modifica, "è il valore a scadenza", fatto, pesi, import CSV,
  caricamento cedolini) deve restare raggiungibile.
- Dati nascosti che oggi si leggono a colpo d'occhio senza un tocco in più (es. il valore di ogni posizione).
- JavaScript lato client per cose che CSS e `<details>` già fanno.

## Vincoli

- Next.js 16.3 App Router, pagine server; CSS puro in `app/globals.css` con i token esistenti (`--positive`,
  `--negative`, `--brand-gradient`, `--c1..c8`, raggi, `.balance-card`, `.tx-avatar`, `.icon-bubble`).
- Movimento: solo `transform`/`opacity`, rispetto di `prefers-reduced-motion` e `prefers-reduced-transparency` come nel
  resto dell'app.
- Accessibilità: segni e testo scritti (il colore rinforza soltanto), meter con ruolo e etichetta, anelli SVG con
  `aria-label`.
- Test esistenti (vitest) verdi, `tsc` ed `eslint` puliti.

## Approcci considerati

1. **Componenti di presentazione condivisi + CSS** (scelto): pochi componenti server nuovi (`HeroCard`, `Ring`,
   `Pill`, `StackBar`, riga espandibile con `<details>`), riusati nelle sei pagine, stile in `globals.css`. Coerente
   con il resto dell'app, nessuna dipendenza nuova, niente JS client.
2. **Libreria di componenti o di grafici** (scartato): aggiunge peso e uno stile estraneo a quello appena costruito.
3. **Solo ritocchi CSS alle classi di oggi** (scartato): non toglie i bottoni su ogni riga né i moduli lunghi, che sono
   il problema.

## Lasciato a chi costruisce

- Forma esatta dei componenti condivisi e nomi delle classi.
- Colori per tipo di investimento e per tipo di scadenza, presi dalla palette esistente.
- Il dettaglio della riga espandibile: `<details>` con le azioni dentro.
