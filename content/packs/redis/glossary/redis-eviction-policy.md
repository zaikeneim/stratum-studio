---
id: term-redis-eviction-policy
kind: term
title: "Policy di eviction"
aliases: ["maxmemory-policy"]
tech: ["redis"]
tags: ["memory", "caching"]
links: ["redis-data-structures-caching", "redis-troubleshooting"]
sources:
  - title: "Redis docs — Key eviction"
    url: https://redis.io/docs/latest/develop/reference/eviction/
last_reviewed: 2026-12-17
---

La regola con cui Redis libera memoria quando supera `maxmemory`: `noeviction` (predefinita) rifiuta le scritture, `allkeys-*` e `volatile-*` rimuovono chiavi secondo LRU, LFU, TTL o a caso.

## Esempio

Un'istanza di sola cache con `allkeys-lfu`.

## Rilevanza operativa

Le policy `allkeys-*` possono rimuovere dati non ricostruibili: cache e dati vanno in istanze separate.
