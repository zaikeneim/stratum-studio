---
id: pe-17-adr
kind: lesson
title: "17 · Architecture Decision Records"
track: track-00
order: 17
level: intermedio
skill_level: L4
diataxis: tutorial
tech: [production-engineering]
links: [term-strangler-fig]
last_reviewed: 2026-12-17
---

## Obiettivi

- Registrare le decisioni architetturali con contesto, alternative e conseguenze.
- Collegare una decisione alle evidenze che la sostengono.
- Gestire il ciclo di vita delle decisioni.

## Concetti

Un ADR è breve e contiene: **titolo**, **stato** (proposto, accettato, sostituito, deprecato), **contesto**, **decisione**, **alternative considerate**, **conseguenze** positive e negative, **evidenze** (test di laboratorio, report, benchmark).

Le decisioni non si cancellano: una decisione superata viene marcata come *sostituita* e punta a quella nuova. Così chi arriva dopo capisce perché le cose sono come sono.

## Scenario

Un anno fa è stato scelto RabbitMQ invece di Kafka; oggi un nuovo responsabile propone di cambiare e nessuno ricorda le ragioni della scelta.

## Esercitazione

1. Scrivi l'ADR della scelta del database ordini tra le alternative del modulo 7.
2. Collega le architetture TO-BE e i report di validazione come evidenze.
3. Scrivi un secondo ADR che sostituisce il primo e verifica il collegamento.
4. Elenca le conseguenze negative accettate.

## Laboratorio

Decisioni in Stratum: un ADR accettato che cita una TO-BE è uno dei requisiti per promuoverla a nuova AS-IS.

## Errori comuni

- ADR scritti dopo mesi, senza le alternative reali.
- Solo conseguenze positive.
- Cancellare le decisioni superate.

## Decisioni e trade-off

- Documentare ogni scelta rallenta: scrivi ADR per decisioni costose da invertire.
- Decisioni prese da un comitato sono condivise ma lente: definisci chi decide.

## Checklist

- [ ] Contesto chiaro
- [ ] Alternative reali
- [ ] Conseguenze negative
- [ ] Evidenze collegate
- [ ] Stato aggiornato

## Deliverable

ADR della decisione principale con evidenze collegate.

## Runbook e approfondimenti

Un ADR che cambia la tecnologia di un componente rende obsoleti i runbook collegati: vanno rivisti.

## Glossario

- Strangler Fig pattern (`term-strangler-fig`)

## Autovalutazione

1. Perché le alternative scartate sono importanti?
2. Quando vale la pena scrivere un ADR?
3. Cosa succede a un ADR superato?
