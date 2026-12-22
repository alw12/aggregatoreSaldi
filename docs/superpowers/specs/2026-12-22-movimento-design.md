# Ridisegno del movimento

**Stato:** approvato il 2026-12-22 (versione "veloce e centrata sulle cifre").

## Perché
Saldi si apre più volte al giorno. Oggi quasi ogni animazione si ripete a ogni visita e dura troppo. Il movimento
deve dire due cose: **dove sei** e **quale cifra è cambiata**.

## Obiettivi
- Cambio pagina: spostamento minimo, circa 200 ms. Voce accesa in basso: circa 280 ms, senza rimbalzo.
- Grafici, barre e anelli si disegnano una volta per sessione e per pagina, entro 500 ms; poi sono già pronti.
- Cambio periodo: la linea del grafico si trasforma da una serie all'altra.
- Avvisi subito visibili; le sezioni in basso entrano in 300 ms, una volta per sessione.
- Righe apribili: si aprono e si chiudono in modo fluido, anche se interrotte a metà.
- Icone animate solo dove dicono qualcosa: aggiorna, occhio, voce accesa.
- Totale: girano solo le cifre cambiate, con un lampo verde o rosso.
- Momenti forti: totale che si aggiorna, grafico che si trasforma e si esplora col dito, carta che si espande nel suo
  dettaglio, "Il tuo anno" rifatto anche per il telefono.

## Fuori
Colori, layout e contenuti restano uguali. Nessuna dipendenza nuova.

## Vincoli
- Con "riduci movimento" si vede subito lo stato finale.
- Niente movimento per ciò che parte dalla tastiera nelle righe apribili.
- Si animano transform e opacity. Unica eccezione l'altezza delle righe apribili: serve a spostare ciò che sta sotto, e
  su iPhone il CSS da solo non lo sa fare.
- Senza JavaScript tutto resta leggibile e apribile.

## Strade considerate
1. **Veloce e centrata sulle cifre** (scelta): poco movimento, concentrato su ciò che cambia.
2. Più scenografica: più effetto al primo sguardo, stanca in un'app quotidiana.
