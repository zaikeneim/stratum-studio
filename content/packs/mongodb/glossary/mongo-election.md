---
id: term-mongo-election
kind: term
title: "Elezione del primary"
aliases: ["election"]
tech: ["mongodb"]
tags: ["replication", "high-availability"]
links: ["mongo-replica-set-concerns"]
sources:
  - title: "MongoDB docs — Replica Set Elections"
    url: https://www.mongodb.com/docs/manual/core/replica-set-elections/
last_reviewed: 2026-12-17
---

Il processo con cui i membri votanti di un replica set scelgono un nuovo primary quando quello attuale non è raggiungibile o si dimette. Serve la maggioranza dei voti.

## Esempio

Con `electionTimeoutMillis` predefinito di 10 secondi, un primary irraggiungibile viene sostituito di solito entro pochi secondi dalla scadenza.

## Rilevanza operativa

Durante l'elezione il replica set non accetta scritture: i driver con `retryWrites` ritentano, ma l'applicazione deve tollerare qualche secondo di errori.
