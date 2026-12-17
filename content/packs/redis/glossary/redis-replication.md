---
id: term-redis-replication
kind: term
title: "Replica Redis"
aliases: ["replication"]
tech: ["redis"]
tags: ["high-availability"]
links: ["redis-high-availability"]
sources:
  - title: "Redis docs — Redis replication"
    url: https://redis.io/docs/latest/operate/oss_and_stack/management/replication/
last_reviewed: 2026-12-17
---

Copia asincrona dei dati da un master a una o più repliche.

## Esempio

`INFO replication` sul master mostra le repliche collegate e il loro offset.

## Rilevanza operativa

Il master conferma prima di replicare: in un failover le ultime scritture possono andare perse. `WAIT` riduce il rischio senza eliminarlo.
