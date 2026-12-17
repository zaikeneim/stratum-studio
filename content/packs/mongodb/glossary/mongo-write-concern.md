---
id: term-mongo-write-concern
kind: term
title: "Write concern"
tech: ["mongodb"]
tags: ["replication", "durability"]
links: ["mongo-replica-set-concerns"]
sources:
  - title: "MongoDB docs — Write Concern"
    url: https://www.mongodb.com/docs/manual/reference/write-concern/
last_reviewed: 2026-12-17
---

Il livello di conferma richiesto per una scrittura: dal solo primary (`w: 1`) alla maggioranza dei membri votanti (`w: "majority"`), con o senza journal.

## Esempio

`w: "majority"` su un replica set di 3 membri conferma la scrittura quando è presente su 2 membri.

## Rilevanza operativa

Solo le scritture confermate con majority sopravvivono con certezza a un failover; da MongoDB 5.0 è il default implicito nella maggior parte delle configurazioni.
