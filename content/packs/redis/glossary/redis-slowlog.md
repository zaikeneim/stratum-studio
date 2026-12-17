---
id: term-redis-slowlog
kind: term
title: "SLOWLOG"
tech: ["redis"]
tags: ["troubleshooting", "observability"]
links: ["redis-troubleshooting"]
sources:
  - title: "Redis docs — SLOWLOG GET"
    url: https://redis.io/docs/latest/commands/slowlog-get/
last_reviewed: 2026-12-17
---

Il registro in memoria dei comandi il cui tempo di esecuzione supera `slowlog-log-slower-than` (default 10 ms).

## Esempio

`SLOWLOG GET 10` mostra un `KEYS session:*` da 1,2 secondi.

## Rilevanza operativa

Misura solo l'esecuzione, non rete né code: uno SLOWLOG vuoto con latenza alta indica cause esterne come fork, swap o rete.
