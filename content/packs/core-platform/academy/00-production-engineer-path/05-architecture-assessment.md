---
id: pe-05-architecture-assessment
kind: lesson
title: "05 · Architecture assessment"
track: track-00
order: 5
level: intermedio
skill_level: L4
diataxis: tutorial
tech: [production-engineering]
links: [term-blast-radius, term-quorum, term-failover]
last_reviewed: 2026-12-17
---

## Obiettivi

- Valutare un'architettura con criteri espliciti e ripetibili.
- Distinguere un rischio reale da una configurazione accettabile nel contesto.
- Scrivere finding con evidenza, impatto e raccomandazione.

## Concetti

Un assessment controlla, per ogni componente e relazione: single point of failure, backup e restore verificati, monitoraggio e alert, health check, requests e limits, esposizione di rete, gestione dei segreti, versioni fuori supporto, owner.

Ogni finding contiene: **evidenza** (cosa si è visto, dove), **motivazione**, **severità** e **confidenza**, **impatto** (blast radius), **raccomandazione** e **alternative**, **modalità di verifica**.

Il contesto conta: una singola replica in laboratorio è accettabile, in produzione per un servizio critico no. Un finding senza evidenza è un'opinione.

## Scenario

Il database ordini è un PostgreSQL singolo con backup notturno mai ripristinato; l'API ha tre repliche ma tutte sullo stesso nodo; Redis è esposto con un LoadBalancer pubblico.

## Esercitazione

1. Modella in Architecture Studio API, database e Redis con le relazioni.
2. Esegui la *Review contestuale* e leggi i finding.
3. Per ognuno decidi se è un rischio reale nel contesto e perché.
4. Calcola il blast radius del database e annota gli elementi colpiti.

## Laboratorio

Usa la review di Architecture Studio e il calcolo del blast radius; registra i rischi accettati e quelli da trattare nel Risk Register.

## Errori comuni

- Elencare problemi senza priorità né impatto.
- Trattare ogni elemento non ridondato come errore critico.
- Scrivere raccomandazioni senza dire come verificarle.

## Decisioni e trade-off

- Ridondanza contro costo e complessità: una seconda replica del database porta replica, failover e monitoraggio da gestire.
- Rigore contro velocità: un assessment completo dei servizi critici vale più di uno superficiale di tutto.

## Checklist

- [ ] Componenti critici modellati
- [ ] Finding con evidenza e severità
- [ ] Blast radius calcolato
- [ ] Rischi registrati con owner

## Deliverable

Rapporto di assessment con finding prioritizzati e rischi nel Risk Register.

## Runbook e approfondimenti

`UNI-PG-002` serve a trasformare «backup mai provato» in un'evidenza.

## Glossario

- Blast radius (`term-blast-radius`)
- Quorum (`term-quorum`)
- Failover (`term-failover`)

## Autovalutazione

1. Quando una singola replica non è un problema?
2. Cosa distingue un finding da un'opinione?
3. Come si misura l'impatto di un guasto?
