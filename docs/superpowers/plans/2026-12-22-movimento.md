# Ridisegno del movimento: piano

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** movimento rapido, una volta per sessione, concentrato su posizione e cifre cambiate.
**Architecture:** `<html data-fresh>` dice al CSS se la pagina è alla prima visita della sessione; lo imposta lo script in
testata al caricamento e `app/first-visit.tsx` a ogni navigazione. Logica pura in `lib/motion.ts`, il resto in CSS e WAAPI.
**Tech Stack:** Next 16, React 19 `ViewTransition`, Motion, GSAP, Web Animations API.
**Spec:** `docs/superpowers/specs/2026-12-22-movimento-design.md`

## Global Constraints
- UI 130–200 ms, spostamenti 280 ms, entrate 300 ms, disegno 480 ms; stagger 40 ms.
- "Riduci movimento": stato finale immediato. Nessuna dipendenza nuova.

## Review Focus
- Serie con numero di punti diverso, o con un punto solo: la linea non deve sparire (test in lib/motion).
- Il totale cambia numero di cifre (999 → 1.000) o segno: rulli e colore giusti (test in lib/motion).
- Doppio tocco rapido su una riga: finisce nello stato giusto, senza altezza bloccata (prova nel browser).
- Pagina arrivata in streaming dopo lo scheletro: i grafici si disegnano una volta sola (prova nel browser).
- Carta senza ultime 4 cifre: il collegamento al dettaglio funziona lo stesso (prova nel browser).

## Tasks
- [x] 1. `lib/motion.ts` con test: `resample(ys, n)`, `lerpYs(a, b, t)`, `digitRolls(before, after)`, `changeTone(before, after, good)`
- [x] 2. Prima visita (`first-visit.tsx`, script in `layout.tsx`, `reveal-on-view.tsx`) e nuovi token e tempi in `globals.css`
- [x] 3. Passaggi tra pagine, lente della barra, icone, tasto aggiorna
- [x] 4. Totale (`count-up.tsx`) e grafico (`trend-chart.tsx`)
- [x] 5. Righe apribili (`fold-motion.tsx`)
- [x] 6. Carta che si espande (`pay-card.tsx`, `/carte` ↔ `/spese-carte`)
- [x] 7. "Il tuo anno" su telefono: schede impilate
- [x] 8. `DESIGN.md`, prove su telefono e computer, controllo finale
