---
id: term-mongo-read-concern
kind: term
title: "Read concern"
tech: ["mongodb"]
tags: ["replication", "consistency"]
links: ["mongo-replica-set-concerns"]
sources:
  - title: "MongoDB docs — Read Concern"
    url: https://www.mongodb.com/docs/manual/reference/read-concern/
last_reviewed: 2026-12-17
---

La garanzia di consistenza di una lettura: `local` (dati del nodo, anche non confermati dalla maggioranza), `majority`, `linearizable`, `snapshot`.

## Esempio

`readConcern: "majority"` non restituisce mai dati che un rollback potrebbe annullare.

## Rilevanza operativa

Con `local` si può leggere una scrittura che sparirà dopo un failover; per dati critici si combina majority in lettura e scrittura.
