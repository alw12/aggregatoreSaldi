# Cosa manca in Saldi

Una lettura dell'app fatta a dicembre 2026, dopo aver ripensato Movimenti, Categorie e regole, Abbonamenti, Costo dei conti, Investimenti, Obiettivi, Stipendio, Buoni pasto e Saldo previsto. In ordine di importanza: prima quello che rende i numeri sbagliati, poi quello che fa risparmiare tempo, poi le idee.

## 1. Numeri che oggi possono essere sbagliati

**Le spese fisse non mensili non vengono riconosciute.**
Il riconoscimento (`recurringSpending` in `lib/budget.ts`) accetta solo addebiti a 20–40 giorni di distanza. Restano fuori le bollette bimestrali di luce e gas (in Italia sono la norma), le rate trimestrali, l'assicurazione e il bollo annuali, gli abbonamenti pagati una volta l'anno. Così mancano in Abbonamenti, nel totale "Spese fisse, al mese" e nel Saldo previsto, che le tratta come spese di tutti i giorni o non le vede.
*Cosa farei:* riconoscere anche le cadenze di 2, 3, 6 e 12 mesi e riportarle a una quota mensile; le annuali diventano scadenze in automatico.

**Non si può dire "questa non è una spesa fissa".**
Se l'app scambia per abbonamento la spesa al supermercato che fai sempre lo stesso giorno, in Abbonamenti puoi solo scegliere tra Lo tengo, Da disdire e Da rivedere. Manca "Non è una spesa fissa", che la tolga dall'elenco e dal Saldo previsto.

**Il Saldo previsto conosce una sola entrata: lo stipendio.**
Rimborsi, affitti incassati, assegni, pensione di un familiare accreditata sul conto: niente di tutto questo entra nella previsione, che quindi è prudente ma a volte troppo pessimista. Le entrate ricorrenti andrebbero riconosciute come le uscite.

**I movimenti in valuta estera sono ignorati quasi ovunque.**
Spese fisse e saldo previsto saltano tutto ciò che non è in euro; in viaggio o con un conto in dollari i totali risultano più bassi del vero. Serve almeno la conversione al cambio del giorno.

## 2. Lavoro a mano che si potrebbe evitare

**Non si importa un estratto conto.**
Per una banca che non passa da PSD2 (o per i movimenti più vecchi di 90–120 giorni, che la banca non dà più) l'unica strada è scriverli uno per uno. Esiste l'esportazione dei movimenti e l'import delle posizioni di investimento, ma non l'import di un CSV o di un PDF di estratto conto.

**Divisione delle spese solo una per volta.**
Chi divide sempre l'affitto o la spesa con qualcuno deve segnarlo ogni mese. Una regola "dividi sempre a metà con…" per controparte toglierebbe il lavoro ripetuto.

## 3. Pezzi che mancano per avere il quadro completo

**Dividendi e cedole.** Gli investimenti mostrano il valore e il guadagno sul prezzo, ma non quanto hanno reso in dividendi o cedole, né il rendimento totale.

**Un piano dei prossimi 12 mesi.** Il Saldo previsto guarda 30 giorni. Mettendo insieme stipendi (con tredicesima e quattordicesima), spese fisse annuali, scadenze e obiettivi, si potrebbe mostrare l'anno che viene, mese per mese, e dire in quali mesi il conto sarà stretto.

**Budget dentro la previsione.** Se hai un tetto per i ristoranti, la previsione potrebbe usare il tetto al posto della media quando la media lo supera, e dirti quanto risparmieresti rispettandolo.

## 4. Idee, se avanza tempo

- **Ricerca in tutta l'app** (un campo unico che trova movimenti, controparti, pagine).
- **Allegati ai movimenti**: la foto dello scontrino o della fattura, utile per il 730 e per le garanzie.
- **Uso in due**: un secondo accesso in sola lettura per il partner, o conti condivisi visti da entrambi.
- **Riepilogo del mese via notifica** il primo del mese: quanto è entrato, quanto è uscito, cosa è cambiato.

## Cosa è già stato sistemato in questo giro

- **Togliere una spesa dai conti**: ora ogni movimento ha "Come contarlo" con tre scelte (Normale, Una tantum, Non contare), e la pagina Categorie e regole spiega tutte le strade, comprese quota divisa e giroconti.
- **Saldo previsto**: lo stipendio usa l'importo del cedolino o la mediana degli ultimi mesi e il giorno lavorativo giusto; tredicesima e quattordicesima sono previste; i soldi messi da parte non contano più come spese; l'estratto della carta di credito non viene più contato due volte; le scadenze non si sommano alle spese fisse uguali; c'è una forbice "tra X e Y" e il dettaglio di come ci si arriva.
