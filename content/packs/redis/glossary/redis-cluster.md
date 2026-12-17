---
id: term-redis-cluster
kind: term
title: "Redis Cluster"
tech: ["redis"]
tags: ["high-availability", "scalability"]
links: ["redis-high-availability"]
sources:
  - title: "Redis docs — Scale with Redis Cluster"
    url: https://redis.io/docs/latest/operate/oss_and_stack/management/scaling/
last_reviewed: 2026-12-17
---

Modalità che distribuisce i dati fra più master tramite 16384 hash slot, con repliche e failover integrati.

## Esempio

Tre master con una replica ciascuno; i client seguono i redirect `MOVED` e `ASK`.

## Rilevanza operativa

Solo il database 0; operazioni multi-chiave e transazioni solo su chiavi dello stesso slot.
