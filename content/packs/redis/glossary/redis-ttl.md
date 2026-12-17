---
id: term-redis-ttl
kind: term
title: "TTL"
aliases: ["time to live", "scadenza"]
tech: ["redis"]
tags: ["caching"]
links: ["redis-data-structures-caching"]
sources:
  - title: "Redis docs — EXPIRE"
    url: https://redis.io/docs/latest/commands/expire/
last_reviewed: 2026-12-17
---

La scadenza di una chiave, in secondi o millisecondi; alla scadenza Redis la rimuove.

## Esempio

`SET session:abc <valore> EX 1800` crea una sessione che scade dopo 30 minuti; `TTL session:abc` mostra i secondi rimanenti.

## Rilevanza operativa

Le chiavi di cache senza TTL crescono fino al limite di memoria; scadenze tutte uguali producono picchi di miss.
