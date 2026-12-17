---
id: term-replica-set
kind: term
title: "Replica set"
aliases: ["replica set MongoDB", "replicaset"]
tech: ["mongodb"]
tags: ["replication", "high-availability"]
links: ["term-oplog", "term-quorum", "term-failover", "UNI-MONGO-001"]
sources:
  - title: "MongoDB docs — Replication"
    url: https://www.mongodb.com/docs/manual/replication/
last_reviewed: 2026-12-17
---

Gruppo di istanze `mongod` che mantengono gli stessi dati: un primary riceve le scritture, i secondary le replicano dall'oplog. Se il primary cade, i membri eleggono un nuovo primary.

## Esempio

Tre membri su tre zone di disponibilità: la perdita di una zona lascia due membri, che hanno la maggioranza ed eleggono un primary in pochi secondi.

## Rilevanza operativa

Un replica set dà alta disponibilità, non backup: una cancellazione si replica su tutti i membri in millisecondi. Servono almeno tre membri votanti (o due più un arbiter, con limiti) per sopravvivere a un guasto. Il replication lag va monitorato, perché un failover con secondary in ritardo può perdere scritture non confermate a maggioranza.
