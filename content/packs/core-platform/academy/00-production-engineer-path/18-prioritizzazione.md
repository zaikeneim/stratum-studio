---
id: pe-18-prioritizzazione
kind: lesson
title: "18 · Prioritizzazione"
track: track-00
order: 18
level: intermedio
skill_level: L4
diataxis: tutorial
tech: [production-engineering]
links: [term-blast-radius, term-error-budget]
last_reviewed: 2026-12-17
---

## Obiettivi

- Ordinare rischi e attività con criteri espliciti e ripetibili.
- Bilanciare riduzione del rischio, valore e costo.
- Rendere trasparenti le scelte di priorità.

## Concetti

Metodi utili:

- **Rischio** = probabilità × impatto, con l'impatto stimato dal blast radius e dalla criticità del servizio.
- **WSJF** (costo del ritardo / durata): favorisce lavori brevi ad alto valore.
- **RICE** (reach, impact, confidence, effort) per le funzionalità di piattaforma.
- **Quick win** con basso costo e alta riduzione del rischio, da fare subito.

Nessun metodo sostituisce il giudizio: serve a rendere visibili le ipotesi e a discuterle.

## Scenario

Hai cinque rischi aperti: backup mai provato, cluster senza aggiornamenti da un anno, Redis esposto, assenza di alert sugli SLO, documentazione mancante. Il team ha capacità per due.

## Esercitazione

1. Stima probabilità e impatto di ciascun rischio.
2. Calcola WSJF per le mitigazioni.
3. Scegli le due priorità e motiva la scelta per iscritto.
4. Indica cosa accetti esplicitamente di non fare.

## Laboratorio

Risk Register e Technical Backlog di Stratum: collega i rischi agli asset e alle mitigazioni.

## Errori comuni

- Priorità dettate da chi chiede più forte.
- Non dichiarare ciò che si rimanda.
- Punteggi precisi su stime incerte.

## Decisioni e trade-off

- Rischi improbabili ma catastrofici (perdita dei dati) possono meritare priorità su rischi frequenti ma lievi.
- Molte attività in parallelo danno l'impressione di progresso ma allungano tutto.

## Checklist

- [ ] Criteri dichiarati
- [ ] Stime scritte
- [ ] Priorità motivate
- [ ] Rinunce esplicite

## Deliverable

Lista prioritizzata con motivazioni e rischi accettati.

## Runbook e approfondimenti

Un backup mai provato si trasforma in evidenza con `UNI-PG-002`: spesso è il quick win con più valore.

## Glossario

- Blast radius (`term-blast-radius`)
- Error budget (`term-error-budget`)

## Autovalutazione

1. Perché dichiarare cosa non si farà?
2. Quando un rischio improbabile ha priorità?
3. Cosa misura il WSJF?
