---
id: eda-rabbitmq-quorum-dlq-backpressure
kind: lesson
title: "RabbitMQ in produzione: Quorum Queue, DLQ e backpressure"
track: track-08
order: 1
level: intermedio
skill_level: L3
diataxis: production-readiness
tech: [rabbitmq, messaging]
tags: [quorum, dlq, backpressure, reliability]
sources:
  - title: RabbitMQ docs — Quorum Queues
    url: https://www.rabbitmq.com/docs/quorum-queues
---

## Affidabilità dei messaggi

Nei sistemi asincroni un broker configurato male trasforma un rallentamento dei consumer in perdita di messaggi o esaurimento della memoria del cluster.

## Regole di progetto

1. **Cluster a 3 nodi e Quorum Queue**: le classic mirrored queues sono deprecate; le Quorum Queue replicano i messaggi con Raft e tollerano la perdita di un nodo su tre.
2. **Dead Letter Queue (DLQ)**: messaggi non elaborabili non devono entrare in loop infinito; dopo un limite di tentativi vanno instradati verso una DLQ monitorata.
3. **Prefetch e consumer**: impostare `prefetch` esplicito e monitorare code con messaggi accumulati e zero consumer attivi.

## Autovalutazione

1. Perché una coda senza consumer con messaggi persistenti in crescita è un rischio critico?
2. Qual è la differenza tra una Quorum Queue e una classic queue su un cluster a 3 nodi?
