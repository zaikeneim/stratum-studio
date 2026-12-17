---
id: tpo-architecture-decisions-risk-prioritization
kind: lesson
title: ADR, gestione dei rischi e prioritizzazione trasparente
track: track-12
order: 1
level: base
skill_level: L4
diataxis: explanation
tech: [governance, architecture]
tags: [adr, risk, rice, wsjf, readiness]
sources:
  - title: Michael Nygard — Documenting Architecture Decisions
    url: https://cognitect.com/blog/2011/11/15/documenting-architecture-decisions
---

## Decisioni tracciabili, non opinioni sparse

Ogni scelta architetturale rilevante (cambio database, migrazione di piattaforma, adozione di un broker) va fissata in un **ADR** (*Architecture Decision Record*) che documenta contesto, alternative scartate e conseguenze, collegato alle viste AS-IS/TO-BE e agli asset coinvolti.

## Prioritizzazione esplicita ed escalation

- I punteggi (modello pesato, RICE, WSJF) rendono espliciti i compromessi tra valore di business, riduzione del rischio e sforzo: **motivano le decisioni, non le sostituiscono**.
- Le **escalation** (incidente, obbligo normativo, vulnerabilità) precedono sempre il punteggio e richiedono un motivo dichiarato.
- Prima del go-live, una **Production Readiness Review** verifica che architettura, backup, SLO, sicurezza, runbook e rollback abbiano evidenze reali.

## Autovalutazione

1. Perché un ADR deve registrare anche le alternative scartate e non solo la soluzione scelta?
2. Quando un item di escalation deve scavalcare il ranking RICE/WSJF?
